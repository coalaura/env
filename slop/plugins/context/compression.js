import { createHash } from "node:crypto";
import { replacePart, settings } from "./pruning.js";

const included = "[included above]";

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
	if (typeof request?.summary !== "string" || !request.summary.trim() || request.summary === included) {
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

function description(selected) {
	return `Compressed ${selected[0].ref} through ${selected.at(-1).ref} (${selected.length} steps).`;
}

export function receipt(selected) {
	// Short labels and a count cannot identify a changed interior or a fork
	// that reused a label. Bind the receipt to the ordered full message IDs.
	const digest = createHash("sha256");

	for (const step of selected) {
		digest.update(step.id).update("\n");
	}

	return `${description(selected)} [${digest.digest("hex").slice(0, 16)}]`;
}

// Replay only successful compress calls present in this branch of history. An
// undo or native compaction may remove the call or some of its source messages.
export function replay(steps) {
	const applied = new Map();

	// Prefer a recent call that must keep its input if a receipt is repeated.
	for (let index = steps.length - 1; index >= 0; index--) {
		const step = steps[index];

		if (!step.complete) {
			continue;
		}

		for (const { call, output } of step.pairs) {
			if (call.name !== "compress" || output.result.type !== "text") {
				continue;
			}

			const selected = range(steps, call.input),
				last = selected?.at(-1);

			if (!last) {
				const previous = applied.get(output.result.value);

				if (!step.protected && previous && sameRequest(previous, call.input)) {
					hideSummary(step, call);
				}

				continue;
			}

			if (last.number >= step.number || step.turn - last.turn < settings.protectedTurns) {
				continue;
			}

			// Older calls only recorded the range description.
			if (output.result.value !== description(selected) && output.result.value !== receipt(selected)) {
				continue;
			}

			applied.set(output.result.value, call.input);

			for (const source of selected) {
				source.eligible = false;
				source.pairs.length = 0;
				source.messages.length = 0;
			}

			// A recent compress call already carries the summary. Leave its
			// input intact and show the summary only there until it ages out.
			if (step.protected) {
				continue;
			}

			const summary = {
				type: "text",
				text: `[Earlier work summarized]\n${call.input.summary}`
			};

			selected[0].messages.push({
				role: "assistant",
				content: [summary]
			});

			hideSummary(step, call);
		}
	}
}

function sameRequest(previous, input) {
	return previous.start === input?.start && previous.end === input.end && previous.summary === input.summary;
}

function hideSummary(step, call) {
	replacePart(step, call, {
		...call,
		input: { ...call.input, summary: included }
	});
}

export function guidance(steps, tokens) {
	const assistants = steps.findLast(step => step.number).number,
		lastUser = steps.findLastIndex(step => step.messages[0]?.role === "user"),
		run = steps.length - lastUser - 1;

	if (tokens >= settings.maxTokens) {
		return "Context is large. Prioritize compressing completed work before more exploration.";
	}

	const periodic = tokens >= settings.minTokens && assistants % settings.reminderEvery === 0,
		prolonged = run >= settings.longRun && (run - settings.longRun) % settings.reminderEvery === 0;

	if (periodic || prolonged) {
		return "Consider compressing completed work to make room for the remaining task.";
	}

	return "";
}
