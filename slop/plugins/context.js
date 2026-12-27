import { Plugin } from "@opencode/plugin";
import { groupSteps, prune } from "./context/pruning.js";
import { input, receipt, replay, select } from "./context/compression.js";
import { guide, instructions, offer, stripEchoes, windowSize } from "./context/guidance.js";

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

async function prepare(ctx, event) {
	const history = await ctx.session.context({ sessionID: event.sessionID }),
		steps = groupSteps(event.messages, history),
		summaryTokens = replay(steps);

	prune(steps);
	stripEchoes(steps);

	return { steps: steps, summaryTokens: summaryTokens };
}

async function watchSessions(ctx, offered, controller) {
	const types = [
		"session.status", "session.deleted", "session.archived",
		"session.execution.succeeded", "session.execution.failed", "session.execution.interrupted",
		"session.revert.staged", "session.revert.committed"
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
			windows = new Map(),
			controller = new AbortController();

		await ctx.model.transform(editor => {
			windows.clear();

			for (const model of editor.list()) {
				windows.set(`${model.providerID}/${model.id}`, windowSize(model.limit));
			}
		});

		await ctx.tool.transform(editor => {
			editor.add({
				name: "compress",
				description: "Replace completed assistant work and tool results with concise summaries. Choose chronological ranges using context-step IDs. User prompts, protected tools and earlier summaries are retained. Never cross a boundary.",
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

					const selections = current && current === offered.get(sessionID) && select(current, request.ranges);

					if (!selections) {
						throw new Error("Choose disjoint ranges in order using context-step IDs from the current request. Start a new range at each boundary.");
					}

					const { title, content } = receipt(selections);

					for (const selected of selections) {
						for (const step of selected) {
							step.eligible = false;
							step.barrier = true;
						}
					}

					await context.progress({ title: title });

					return { content: content };
				}
			});
		});

		// Background summaries may run during an active tool call. They only
		// consume the projection and must never replace its offered boundaries.
		await ctx.session.hook("compaction", async event => {
			delete event.tools?.compress;

			const session = await ctx.session.get({ sessionID: event.sessionID });

			if (controller.signal.aborted || session.parentID) {
				return;
			}

			const { steps } = await prepare(ctx, event);

			event.messages = steps.flatMap(step => step.messages);
		});

		await ctx.session.hook("context", async event => {
			const { sessionID, agent, model } = event,
				pending = [];

			// Idle or a newer request can invalidate this one while the lookups run.
			offered.set(sessionID, pending);

			try {
				if (controller.signal.aborted || !await primary(ctx, sessionID, agent)) {
					delete event.tools.compress;

					return;
				}

				const { steps, summaryTokens } = await prepare(ctx, event);

				if (offered.get(sessionID) !== pending) {
					delete event.tools.compress;

					return;
				}

				if (event.tools.compress) {
					event.system.push({ type: "text", text: instructions });

					if (steps.some(step => step.eligible)) {
						const limit = windows.get(`${model.providerID}/${model.id}`) ?? Infinity;

						guide(steps, summaryTokens, limit);

						offered.set(sessionID, offer(steps));
					}
				}

				event.messages = steps.flatMap(step => step.messages);
			} finally {
				if (offered.get(sessionID) === pending) {
					offered.delete(sessionID);
				}
			}
		});

		void watchSessions(ctx, offered, controller);

		return () => {
			controller.abort();
			offered.clear();
		};
	}
});
