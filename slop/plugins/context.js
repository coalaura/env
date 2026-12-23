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

async function lastUsage(ctx, session) {
	// Session totals accumulate every request, including repeated cached input.
	if (usage(session.tokens) < settings.minTokens) {
		return 0;
	}

	const history = await ctx.session.context({ sessionID: session.id }),
		last = history.findLast(entry => entry.type === "assistant" && entry.tokens);

	return last ? usage(last.tokens) : 0;
}

function mark(step) {
	if (step.eligible) {
		const message = step.messages[0],
			label = { type: "text", text: `[step:${step.ref}]\n` };

		message.content = [label, ...message.content];
	}

	return {
		ref: step.ref,
		eligible: step.eligible
	};
}

export default Plugin.define({
	id: "coalaura.context",

	async setup(ctx) {
		// Only retain the boundaries offered for this request, never the conversation.
		const offered = new Map();

		await ctx.tool.transform(editor => {
			editor.add({
				name: "compress",
				description: "Summarize a completed, contiguous range of [step:ID] assistant steps and their tool results. Use the IDs without brackets or prefix. Never cross user messages or unmarked steps. Do not copy secrets into the summary.",
				input: input,
				options: { codemode: false, permission: "compress" },
				async execute(request, context) {
					const { sessionID, agent } = context;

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

					const selected = range(offered.get(sessionID) ?? [], request);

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

		await ctx.session.hook("experimental.idle", event => {
			offered.delete(event.sessionID);
		});

		for (const hook of ["context", "compaction"]) {
			await ctx.session.hook(hook, async event => {
				const session = await primary(ctx, event.sessionID, event.agent);

				if (!session) {
					delete event.tools.compress;

					return;
				}

				const steps = groupSteps(event.messages);

				replay(steps);
				prune(steps);

				event.messages = steps.flatMap(step => step.messages);

				if (hook === "compaction" || !event.tools.compress || !steps.some(step => step.eligible)) {
					offered.delete(event.sessionID);

					delete event.tools.compress;

					return;
				}

				offered.set(event.sessionID, steps.map(mark));

				const reminder = guidance(steps, await lastUsage(ctx, session));

				if (reminder) {
					event.system.push({ type: "text", text: reminder });
				}
			});
		}
	}
});
