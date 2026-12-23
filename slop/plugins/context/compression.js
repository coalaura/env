import { settings } from "./pruning.js";

export const input = {
	type: "object",
	properties: {
		start: { type: "string", description: "First marked step ID, inclusive." },
		end: { type: "string", description: "Last marked step ID, inclusive." },
		summary: { type: "string", description: "Concise replacement preserving decisions, constraints, paths, findings, verification and outstanding work." }
	},
	required: ["start", "end", "summary"],
	additionalProperties: false
};

export function range(steps, request) {
	if (typeof request?.summary !== "string" || !request.summary.trim()) {
		return;
	}

	const start = steps.findIndex(step => step.ref === request.start),
		end = steps.findIndex(step => step.ref === request.end);

	if (start < 0 || end < start) {
		return;
	}

	const selected = steps.slice(start, end + 1);

	if (selected.every(step => step.eligible)) {
		return selected;
	}
}

export function receipt(selected) {
	return `Compressed ${selected[0].ref} through ${selected.at(-1).ref} (${selected.length} steps).`;
}

// Replay only successful compress calls present in this branch of history. An
// undo or native compaction may remove the call or some of its source messages.
export function replay(steps) {
	for (const step of steps) {
		if (!step.complete) {
			continue;
		}

		for (const { call, output } of step.pairs) {
			if (call.name !== "compress" || output.result.type !== "text") {
				continue;
			}

			const selected = range(steps, call.input);

			if (!selected || selected.at(-1).turn >= step.turn || output.result.value !== receipt(selected)) {
				continue;
			}

			for (const source of selected) {
				source.eligible = false;
				source.pairs = [];
				source.messages = [];
			}

			const summary = {
				type: "text",
				text: `[Earlier work summarized]\n${call.input.summary}`
			};

			selected[0].messages.push({
				role: "assistant",
				content: [summary]
			});

			call.input = {
				...call.input,
				summary: "[included above]"
			};
		}
	}
}

export function guidance(steps, tokens) {
	const turns = steps.findLast(step => step.turn).turn,
		lastUser = steps.findLastIndex(step => step.messages[0]?.role === "user"),
		run = steps.length - lastUser - 1;

	if (tokens >= settings.maxTokens) {
		return "Context is large. Prioritize compressing completed work before more exploration.";
	}

	const periodic = tokens >= settings.minTokens && turns % settings.reminderEvery === 0,
		prolonged = run >= settings.longRun && (run - settings.longRun) % settings.reminderEvery === 0;

	if (periodic || prolonged) {
		return "Consider compressing completed work to make room for the remaining task.";
	}

	return "";
}
