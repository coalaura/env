import { Plugin } from "@opencode/plugin";
import { groupSteps, prune, settings } from "./context/pruning.js";
import { guidance, input, range, receipt, replay } from "./context/compression.js";

async function primary(ctx, sessionID, agent) {
	const session = await ctx.session.get({ sessionID: sessionID });

	if (session.parentID) {
		return;
	}

	const { data } = await ctx.agent.get({ agentID: agent });

	if (data?.mode === "primary" || data?.mode === "all") {
		return session;
	}
}

function usage(tokens) {
	return tokens.input + tokens.output + tokens.cache.read + tokens.cache.write;
}

function lastUsage(history, session) {
	// Session totals accumulate every request, including repeated cached input.
	if (usage(session.tokens) < settings.minTokens) {
		return 0;
	}

	const last = history.findLast(entry => entry.type === "assistant" && entry.tokens);

	return last ? usage(last.tokens) : 0;
}

function hasOlderTurns(messages) {
	let turns = 0;

	for (const message of messages) {
		if (message.role === "user" && ++turns > settings.protectedTurns) {
			return true;
		}
	}

	return false;
}

async function prepare(ctx, event) {
	const session = await primary(ctx, event.sessionID, event.agent);

	if (!session) {
		return;
	}

	// Skills and synthetic messages also arrive with role "user". Only
	// count stored prompts that are present in this request's transcript.
	const history = await ctx.session.context({ sessionID: event.sessionID }),
		users = new Set();

	for (const entry of history) {
		if (entry.type === "user") {
			users.add(entry.id);
		}
	}

	if (users.size <= settings.protectedTurns) {
		return;
	}

	const steps = groupSteps(event.messages, users);

	replay(steps);
	prune(steps);

	return { steps: steps, tokens: lastUsage(history, session) };
}

function mark(step) {
	if (step.eligible) {
		const message = step.messages[0],
			label = { type: "text", text: `[step:${step.ref}]\n` };

		step.messages[0] = {
			...message,
			content: [label, ...message.content]
		};
	}

	return {
		id: step.id,
		ref: step.ref,
		eligible: step.eligible
	};
}

async function watchSessions(ctx, offered, controller) {
	const types = [
		"session.status", "session.deleted", "session.archived",
		"session.execution.succeeded", "session.execution.failed", "session.execution.interrupted",
		"session.revert.staged", "session.revert.committed", "session.compaction.ended"
	];

	try {
		for await (const event of ctx.event.subscribe({ types: types, signal: controller.signal })) {
			if (event.type !== "session.status" || event.data.status.type === "idle") {
				offered.delete(event.data.sessionID);
			}
		}
	} catch (error) {
		if (!controller.signal.aborted) {
			console.error("Context session event stream failed:", error);
		}
	} finally {
		controller.abort();
		offered.clear();
	}
}

export default Plugin.define({
	id: "coalaura.context",

	async setup(ctx) {
		// Only retain the boundaries offered for this request, never the conversation.
		const offered = new Map(),
			controller = new AbortController();

		await ctx.tool.transform(editor => {
			editor.add({
				name: "compress",
				description: "Summarize a completed, contiguous range of [step:ID] assistant steps and their tool results. Use the IDs without brackets or prefix. Never cross user messages or unmarked steps. Do not copy secrets into the summary.",
				input: input,
				options: { codemode: false, permission: "compress" },
				async execute(request, context) {
					const { sessionID, agent } = context,
						current = offered.get(sessionID);

					if (!await primary(ctx, sessionID, agent)) {
						throw new Error("Compression is disabled for subagents.");
					}

					await ctx.permission.assert({
						sessionID: sessionID,
						agent: agent,
						action: "compress",
						resources: ["*"],
						source: {
							type: "tool",
							messageID: context.messageID,
							id: context.id
						}
					});

					const selected = current && current === offered.get(sessionID) && range(current, request);

					if (!selected) {
						throw new Error("Choose a contiguous range of marked steps from the current request.");
					}

					for (const step of selected) {
						step.eligible = false;
					}

					return { content: receipt(selected) };
				}
			});
		});

		for (const hook of ["context", "compaction"]) {
			await ctx.session.hook(hook, async event => {
				const sessionID = event.sessionID;

				if (controller.signal.aborted || !hasOlderTurns(event.messages)) {
					offered.delete(sessionID);
					delete event.tools.compress;

					return;
				}

				// Idle or a newer request can invalidate this one while the lookups run.
				const pending = [];

				offered.set(sessionID, pending);

				try {
					const prepared = await prepare(ctx, event);

					if (!prepared || offered.get(sessionID) !== pending) {
						delete event.tools.compress;

						return;
					}

					const { steps, tokens } = prepared;

					if (hook === "compaction" || !event.tools.compress || !steps.some(step => step.eligible)) {
						delete event.tools.compress;
					} else {
						const reminder = guidance(steps, tokens);

						if (reminder) {
							event.system.push({ type: "text", text: reminder });
						}

						offered.set(sessionID, steps.map(mark));
					}

					event.messages = steps.flatMap(step => step.messages);
				} finally {
					if (offered.get(sessionID) === pending) {
						offered.delete(sessionID);
					}
				}
			});
		}

		void watchSessions(ctx, offered, controller);

		return () => {
			controller.abort();
			offered.clear();
		};
	}
});
