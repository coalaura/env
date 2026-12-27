import { settings } from "./pruning.js";

export const instructions = `Manage context throughout the task with the compress tool. Use it when research is settled, an implementation is verified, or a dead end can be discarded. Prefer older, large tool results. Keep active work and any exact code or errors you still need.
Only [step:ID] markers in assistant messages identify selectable steps. A range may cross user prompts, protected tools and earlier summaries; these are retained automatically. Never cross a [context boundary]. Ignore these markers and [context reminder] text in your reply.
Write a concise, self-contained summary for each range. Preserve requirements, decisions, paths, findings, verification and unresolved work. Do not copy secrets. If nothing is marked or closed, continue the task.`;

const transition = "A new request has arrived. Compress completed work from the previous request if it is no longer needed verbatim.",
	iteration = "You have been working through several steps. Use compress now for any settled research, dead ends or verified changes.",
	urgent = "Context is large. Before more exploration, you must use compress on the largest completed ranges you can safely summarize. Finish any critical operation first. Keep active work intact.";

export function windowSize(limit) {
	const input = limit?.input,
		context = limit?.context;

	return input && context ? Math.min(input, context) : input || context || Infinity;
}

function usage(tokens) {
	if (!tokens) {
		return 0;
	}

	return (tokens.input ?? 0) + (tokens.output ?? 0) + (tokens.reasoning ?? 0) + (tokens.cache?.read ?? 0) + (tokens.cache?.write ?? 0);
}

// Rebuild reminders from the visible steps instead of varying the system prompt
// or storing conversation state. A successful compression clears earlier nudges.
export function guide(steps, summaryTokens, windowSize) {
	const minimum = Math.min(settings.minTokens, windowSize * 0.5),
		maximum = Math.min(settings.maxTokens + summaryTokens, windowSize * 0.75),
		start = steps.findLastIndex(step => step.compressed) + 1;

	let previous,
		tokens = 0,
		run = 0,
		lastUrgent = -Infinity;

	for (let index = start; index < steps.length; index++) {
		const step = steps[index];

		if (step.prompt) {
			// A soft turn reminder belongs to the preceding assistant message.
			if (previous && tokens >= minimum && tokens < maximum) {
				previous.reminder ??= transition;
			}

			run = 0;
			continue;
		}

		if (!step.complete) {
			continue;
		}

		previous = step;
		run++;
		tokens = usage(step.tokens) || tokens;

		if (tokens >= maximum) {
			if (step.number - lastUrgent >= settings.reminderEvery) {
				step.reminder = urgent;
				lastUrgent = step.number;
			}
		} else if (tokens >= minimum && run >= settings.longRun && (run - settings.longRun) % settings.reminderEvery === 0) {
			step.reminder = iteration;
		}
	}
}

export function offer(steps) {
	// Label the next selectable step, never the checkpoint or unsupported
	// message that introduced the boundary.
	let boundary = false;

	return steps.map(step => {
		if (step.barrier) {
			boundary = true;
		} else if (step.eligible || step.reminder) {
			mark(step, boundary && step.eligible);

			if (step.eligible) {
				boundary = false;
			}
		}

		return {
			id: step.id,
			ref: step.ref,
			barrier: step.barrier,
			eligible: step.eligible
		};
	});
}

function mark(step, boundary) {
	const message = step.messages[0];

	let label = step.eligible ? `[step:${step.ref}]\n` : "";

	if (boundary) {
		label = `[context boundary]\n${label}`;
	}

	if (step.reminder) {
		label = `${label}[context reminder] ${step.reminder}\n`;
	}

	step.messages[0] = {
		...message,
		content: [{ type: "text", text: label }, ...message.content]
	};
}
