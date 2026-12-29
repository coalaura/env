export const settings = {
	protectedSteps: 2,
	errorAge: 3,
	deduplicate: true,
	minReclaimableTokens: 8192,
	minTokens: 50000,
	maxTokens: 85000,
	reminderEvery: 5,
	longRun: 12,
	protectedTools: new Set([
		"compress", "subagent", "task", "skill", "question", "todowrite", "todoread",
		"plan_enter", "plan_exit"
	])
};

// Only complete, local call/result pairs may be removed together.
function inspect(step) {
	const calls = new Map();

	for (const part of step.messages[0].content) {
		if (part.type === "text" || part.type === "reasoning") {
			continue;
		}

		if (part.type !== "tool-call" || !part.id || part.providerExecuted || part.namespace || calls.has(part.id)) {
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
				output: part,
				pinned: settings.protectedTools.has(call.name)
			});

			calls.delete(part.id);
		}
	}

	step.complete = calls.size === 0;
}

export function groupSteps(messages, history) {
	const steps = [],
		references = new Map(),
		entries = new Map(),
		checkpoint = messages.findLastIndex(message => message.content.some(part => part.type === "compaction"));

	for (const entry of history) {
		entries.set(entry.id, entry);
	}

	let turns = 0,
		assistants = 0;

	for (let index = 0; index < messages.length; index++) {
		const message = messages[index],
			entry = entries.get(message.id),
			live = index > checkpoint;

		// A provider's replacement window is already compacted. Its retained
		// messages and receipts do not describe the live transcript.
		const prompt = live && message.role === "user" && entry?.type === "user";

		if (prompt) {
			turns++;
		}

		const assistant = message.role === "assistant",
			ref = live && assistant && message.id ? message.id.slice(-10) : null;

		const step = {
			id: message.id,
			messages: [message],
			pairs: [],
			complete: false,
			prompt: prompt,
			tokens: entry?.type === "assistant" ? entry.tokens : undefined,
			turn: turns,
			number: 0,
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

			if (live && entry?.type === "assistant") {
				inspect(step);

				if (step.complete) {
					step.number = ++assistants;
				}
			}
		}
	}

	for (const step of steps) {
		step.age = assistants - step.number;
		step.protected = step.age < settings.protectedSteps;
		step.barrier = step.messages[0].role !== "user" && (!step.complete || !step.ref);
		step.eligible = step.complete && !!step.ref && (!step.pairs.length || step.pairs.some(pair => !pair.pinned));
	}

	return steps;
}

// Keep protected calls at their original position, including their matching results.
export function summarize(step) {
	step.eligible = false;

	retainPairs(step, step.pairs.filter(pair => pair.pinned), false);
}

export function retainPairs(step, pairs, keepText) {
	step.pairs = pairs;

	if (!pairs.length && !keepText) {
		step.messages.length = 0;

		return;
	}

	const ids = pairs.length ? new Set(pairs.map(pair => pair.call.id)) : undefined;

	step.messages = step.messages.flatMap(message => {
		const content = message.content.filter(part => {
			if (part.type === "text") {
				return keepText;
			}

			// Providers may require reasoning alongside surviving calls.
			return part.type === "reasoning" ? pairs.length > 0 : ids?.has(part.id);
		});

		return content.length ? [{ ...message, content: content }] : [];
	});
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
	const seen = new Map();

	for (let index = steps.length - 1; index >= 0; index--) {
		const step = steps[index];

		if (!step.complete) {
			continue;
		}

		for (const { call, output, pinned } of step.pairs) {
			if (pinned) {
				continue;
			}

			const result = output.result;

			if (result.type === "error") {
				if (!step.protected && step.age >= settings.errorAge) {
					trimFailedInput(step, call);
				}

				continue;
			}

			if (!settings.deduplicate) {
				continue;
			}

			// Keep large text outputs by reference. Repeated reads and commands
			// with different results can be evidence of an intervening edit.
			const key = JSON.stringify([call.name, call.input, result.type], orderedKeys),
				value = result.type === "text" ? result.value : JSON.stringify(result.value),
				outputs = seen.get(key);

			if (!outputs) {
				seen.set(key, new Set([value]));
			} else if (!step.protected && outputs.has(value)) {
				replacePart(step, output, {
					...output,
					result: { type: "text", value: "[duplicate result omitted; see later call]" }
				});
			} else {
				outputs.add(value);
			}
		}
	}
}

function orderedKeys(key, value) {
	if (!value || typeof value !== "object" || Array.isArray(value)) {
		return value;
	}

	const sorted = Object.create(null);

	for (const name of Object.keys(value).sort()) {
		sorted[name] = value[name];
	}

	return sorted;
}

function trimFailedInput(step, call) {
	if (!call.input || typeof call.input !== "object" || Array.isArray(call.input)) {
		return;
	}

	let input;

	for (const key of Object.keys(call.input)) {
		const value = call.input[key];

		// Keep paths and short arguments that explain the error.
		if (typeof value === "string" && value.length > 256) {
			input ??= { ...call.input };
			input[key] = "[failed input omitted]";
		}
	}

	if (input) {
		replacePart(step, call, { ...call, input: input });
	}
}
