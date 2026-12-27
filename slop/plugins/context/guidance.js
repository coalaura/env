import { settings } from "./pruning.js";

export const instructions = `Manage context throughout the task with the compress tool. Use it when research is settled, an implementation is verified, or a dead end can be discarded. Prefer older, large tool results. Keep active work and any exact code or errors you still need.
Private context-step tags follow the assistant work and tool results they describe. Use their id attributes only as compress arguments. Never print tags, IDs or reminders in chat. A tag with boundary="true" starts a new range. User prompts, protected tools and earlier summaries are retained automatically.
Write a concise, self-contained summary for each range. Preserve requirements, decisions, paths, findings, verification and unresolved work. Do not copy secrets. If nothing is marked or closed, continue the task.`;

const echo = /^(?:(?:\[context boundary\]\r?\n)?\[step:[\w-]{10}\][ \t]*(?:\r?\n|$))+/,
	transition = "A new request has arrived. Compress completed work from the previous request if it is no longer needed verbatim.",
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
			// A soft turn reminder belongs to the preceding step.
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

// Older requests prefixed assistant messages with IDs that models sometimes
// copied into chat. Only remove leading marker lines from the request copy.
export function stripEchoes(steps) {
	for (const step of steps) {
		const message = step.messages[0];

		if (!step.complete || !message || !message.content.some(isEcho)) {
			continue;
		}

		const content = message.content.flatMap(part => {
			if (!isEcho(part)) {
				return part;
			}

			const text = part.text.replace(echo, "");

			return text ? { ...part, text: text } : [];
		});

		if (content.length) {
			step.messages[0] = { ...message, content: content };
		} else {
			step.messages.shift();
		}
	}
}

function isEcho(part) {
	return part.type === "text" && echo.test(part.text);
}

export function offer(steps) {
	// Label the next selectable step, never the checkpoint or unsupported
	// message that introduced the boundary.
	let boundary = false;

	return steps.map(step => {
		if (step.barrier) {
			boundary = true;
		} else if (step.messages.length && (step.eligible || step.reminder)) {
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
	const id = step.eligible ? ` id="${step.ref}"` : "",
		start = boundary ? ` boundary="true"` : "",
		tag = step.reminder ? `<context-step${id}${start}>${step.reminder}</context-step>` : `<context-step${id}${start}/>`,
		message = step.messages.at(-1),
		output = message.role === "tool" ? message.content.at(-1) : undefined,
		result = output?.result;

	// Assistant text teaches the model how to reply. Keep metadata on the
	// input side, after the entire call group, even for text-only steps.
	if (result?.type !== "content" && typeof result?.value !== "string") {
		step.messages.push({
			role: "user",
			content: [{ type: "text", text: tag }]
		});

		return;
	}

	const value = result.type === "content" ? [...result.value, { type: "text", text: tag }] : `${result.value}\n${tag}`,
		replacement = { ...output, result: { ...result, value: value } };

	step.messages[step.messages.length - 1] = {
		...message,
		content: message.content.with(-1, replacement)
	};
}
