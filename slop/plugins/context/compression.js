import { createHash } from "node:crypto";
import { replacePart, summarize } from "./pruning.js";

const included = "[included above]";

export const input = {
	type: "object",
	properties: {
		ranges: {
			type: "array",
			description: "One or more disjoint ranges in chronological order. Use the IDs inside [step:ID], without the prefix or brackets.",
			minItems: 1,
			items: {
				type: "object",
				properties: {
					start: { type: "string", description: "First marked step ID, inclusive." },
					end: { type: "string", description: "Last marked step ID, inclusive." },
					summary: { type: "string", description: "Self-contained replacement preserving decisions, constraints, paths, findings, verification and outstanding work. Omit secrets." }
				},
				required: ["start", "end", "summary"],
				additionalProperties: false
			}
		}
	},
	required: ["ranges"],
	additionalProperties: false
};

// Validate the whole batch before consuming any steps. Only marked steps are
// replaced; user messages, pinned tools and earlier summaries stay in place.
export function select(steps, ranges, before = steps.length) {
	if (!Array.isArray(ranges) || !ranges.length) {
		return;
	}

	const selections = [];

	let cursor = 0;

	for (const request of ranges) {
		if (typeof request?.summary !== "string" || !request.summary.trim() || request.summary === included) {
			return;
		}

		while (cursor < before && steps[cursor].ref !== request.start) {
			cursor++;
		}

		if (cursor >= before || !steps[cursor].eligible) {
			return;
		}

		const start = cursor;

		while (cursor < before && !steps[cursor].barrier && steps[cursor].ref !== request.end) {
			cursor++;
		}

		if (cursor >= before || !steps[cursor].eligible) {
			return;
		}

		cursor++;
		selections.push(steps.slice(start, cursor));
	}

	return selections;
}

export function receipt(selections) {
	const digest = createHash("sha256");

	let count = 0;

	// Bind each boundary and the exact set being replaced to full message IDs.
	for (const selected of selections) {
		for (const step of selected) {
			if (step.eligible) {
				count++;
			}

			digest.update(step.eligible ? "+" : "-").update(step.id ?? "").update("\n");
		}

		digest.update("\n");
	}

	const title = `Compressed ${count} ${count === 1 ? "step" : "steps"} in ${selections.length} ${selections.length === 1 ? "range" : "ranges"}`;

	return {
		title: title,
		content: `${title}. [${digest.digest("hex").slice(0, 16)}]`
	};
}

function matchesLegacy(selected, output, turn) {
	const first = selected[0],
		last = selected.at(-1);

	if (turn - last.turn < 2 || !selected.every(step => step.eligible)) {
		return false;
	}

	const description = `Compressed ${first.ref} through ${last.ref} (${selected.length} steps).`,
		digest = createHash("sha256");

	for (const step of selected) {
		digest.update(step.id).update("\n");
	}

	return output === description || output === `${description} [${digest.digest("hex").slice(0, 16)}]`;
}

function receiptText(result) {
	if (result.type === "text") {
		return result.value;
	}

	if (result.type === "content" && result.value.length === 1 && result.value[0].type === "text") {
		return result.value[0].text;
	}
}

// Replay in order: a subsequent range can span an already summarized section.
// Undo, forks and native compaction may remove the receipt or part of its source.
export function replay(steps) {
	let summaryTokens = 0;

	for (const [index, step] of steps.entries()) {
		if (!step.complete) {
			continue;
		}

		for (const { call, output } of step.pairs) {
			if (call.name !== "compress") {
				continue;
			}

			const legacy = !Array.isArray(call.input?.ranges),
				ranges = legacy ? [call.input] : call.input.ranges,
				selections = select(steps, ranges, index);

			if (!selections) {
				continue;
			}

			const value = receiptText(output.result),
				valid = legacy ? matchesLegacy(selections[0], value, step.turn) : receipt(selections).content === value;

			if (!valid) {
				continue;
			}

			step.compressed = true;

			for (const [position, selected] of selections.entries()) {
				const summary = ranges[position].summary;

				summaryTokens += Math.ceil(summary.length / 4);

				for (const source of selected) {
					if (source.eligible) {
						summarize(source);
					}
				}

				// Recent tool calls already carry the full summary. Once they age
				// out, place it after the last source (including intervening prompts).
				if (!step.protected) {
					selected.at(-1).messages.push({
						role: "assistant",
						content: [{ type: "text", text: `[Earlier work summarized]\n${summary}` }]
					});
				}
			}

			if (!step.protected) {
				const hidden = ranges.map(request => ({ ...request, summary: included }));

				replacePart(step, call, {
					...call,
					input: legacy ? hidden[0] : { ranges: hidden }
				});
			}
		}
	}

	return summaryTokens;
}
