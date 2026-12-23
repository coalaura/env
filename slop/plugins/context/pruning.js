export const settings = {
	protectedTurns: 2,
	errorAge: 3,
	deduplicate: true,
	minTokens: 50000,
	maxTokens: 85000,
	reminderEvery: 5,
	longRun: 12,
	protectedTools: new Set([
		"compress", "subagent", "skill", "question", "todowrite", "todoread",
		"plan_enter", "plan_exit", "write", "edit", "patch", "apply_patch",
		"batch", "execute"
	])
};

// Only complete, local call/result pairs may be removed together. Keep an entire
// parallel batch if any member needs protection.
function inspect(step) {
	const calls = new Map();

	for (const part of step.messages[0].content) {
		if (part.type === "text" || part.type === "reasoning") {
			continue;
		}

		if (part.type !== "tool-call" || part.providerExecuted || part.namespace || calls.has(part.id)) {
			return;
		}

		calls.set(part.id, part);
	}

	for (let index = 1; index < step.messages.length; index++) {
		for (const part of step.messages[index].content) {
			const call = calls.get(part.id);

			if (!call || part.type !== "tool-result" || part.name !== call.name || part.running || part.providerExecuted || part.namespace) {
				return;
			}

			if (part.result.type === "content" && part.result.value.some(item => item.type !== "text")) {
				return;
			}

			step.pairs.push({
				call: call,
				output: part
			});

			calls.delete(part.id);
		}
	}

	step.complete = calls.size === 0;
}

export function groupSteps(messages, users) {
	const steps = [],
		references = new Map(),
		checkpoint = messages.findLastIndex(message => message.content.some(part => part.type === "compaction"));

	let turns = 0,
		assistants = 0;

	for (let index = 0; index < messages.length; index++) {
		const message = messages[index];

		// A provider's replacement window is already compacted. Its retained
		// messages and receipts do not describe the live transcript.
		if (index > checkpoint && message.role === "user" && (!users || users.has(message.id))) {
			turns++;
		}

		const assistant = message.role === "assistant",
			ref = assistant && message.id ? message.id.slice(-10) : null;

		const step = {
			id: message.id,
			messages: [message],
			pairs: [],
			complete: false,
			turn: turns,
			number: assistant ? ++assistants : 0,
			ref: ref
		};

		steps.push(step);

		if (ref) {
			const previous = references.get(ref);

			if (previous) {
				previous.ref = null;
				step.ref = null;
			} else {
				references.set(ref, step);
			}
		}

		if (assistant) {
			while (messages[index + 1]?.role === "tool") {
				step.messages.push(messages[++index]);
			}

			if (step.turn) {
				inspect(step);
			}
		}
	}

	for (const step of steps) {
		step.age = assistants - step.number;
		step.protected = turns - step.turn < settings.protectedTurns;
		step.eligible = step.complete && !!step.ref && !step.protected && !step.pairs.some(pair => settings.protectedTools.has(pair.call.name));
	}

	return steps;
}

// Request and compaction hooks can share parts with the original history.
export function replacePart(step, part, replacement) {
	for (const [index, message] of step.messages.entries()) {
		const position = message.content.indexOf(part);

		if (position !== -1) {
			step.messages[index] = {
				...message,
				content: message.content.with(position, replacement)
			};

			return;
		}
	}
}

export function prune(steps) {
	const seen = new Set();

	for (let index = steps.length - 1; index >= 0; index--) {
		const step = steps[index];

		if (!step.complete) {
			continue;
		}

		for (const { call, output } of step.pairs) {
			if (settings.protectedTools.has(call.name)) {
				continue;
			}

			const result = output.result;

			if (result.type === "error") {
				if (step.eligible && step.age >= settings.errorAge) {
					replacePart(step, output, {
						...output,
						result: { type: "error", value: "[stale error omitted]" }
					});
				}

				continue;
			}

			if (!settings.deduplicate) {
				continue;
			}

			// The same read or shell command can return different results after an edit.
			const key = JSON.stringify([call.name, call.input, result]);

			if (step.eligible && seen.has(key)) {
				replacePart(step, output, {
					...output,
					result: { type: "text", value: "[duplicate result omitted; see later call]" }
				});
			} else {
				seen.add(key);
			}
		}
	}
}
