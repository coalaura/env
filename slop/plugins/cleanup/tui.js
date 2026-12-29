import { readFileSync } from "node:fs";
import { Plugin } from "@opencode/plugin/tui";
import { createElement, spread } from "@opentui/solid";
import { createMemo } from "solid-js";
import { agentLabel } from "../models/agent.js";
import { requiredProvider } from "../models/providers.js";

const prompt = readFileSync(new URL("./prompt.md", import.meta.url), "utf8").trim();
const terra = "openai/gpt-6.1-terra";
const defaults = new Map([
	["openai", terra],
	["openrouter", "openrouter/deepseek/deepseek-v4.1-flash-1017"],
	["llama.cpp", "llama.cpp/local-model"],
	["solo", terra],
	["build", terra],
	["plan", terra],
]);

export default Plugin.define({
	id: "coalaura.cleanup",

	setup(ctx) {
		async function cleanup(anchor, input = "") {
			const route = ctx.ui.router.current(),
				session = route.type === "session" ? ctx.data.session.get(route.sessionID) : undefined,
				location = session?.location ?? ctx.location ?? ctx.data.location.default(),
				agent = agentLabel(anchor)?.plainText.toLowerCase() || session?.agent || ctx.data.location.agent.list(location)?.[0]?.id;

			if (!agent) {
				throw new Error("No active agent");
			}

			const models = ctx.data.location.model;

			if (!models.list(location)) {
				await models.sync(location);
			}

			const provider = requiredProvider(agent),
				preferred = defaults.get(agent) ?? terra,
				selected = ctx.ui.model.current(),
				options = [];

			let defaultModel, currentModel;

			for (const model of models.list(location) ?? []) {
				if (model.status === "deprecated" || (provider && model.providerID !== provider)) {
					continue;
				}

				const value = { providerID: model.providerID, id: model.id };

				if (`${model.providerID}/${model.id}` === preferred) {
					defaultModel = value;
				}

				if (selected?.providerID === model.providerID && selected.modelID === model.id) {
					currentModel = value;
				}

				options.push({
					title: model.name,
					description: model.providerID,
					value: value
				});
			}

			if (!options.length) {
				throw new Error(`No cleanup models available for ${agent}`);
			}

			const model = await ctx.ui.dialog.select({
				title: `Cleanup model for ${agent}`,
				placeholder: "Filter models (Enter to run, Esc to cancel)",
				current: defaultModel ?? currentModel ?? options[0].value,
				options: options
			});

			if (!model) {
				return;
			}

			const client = ctx.client.session;
			let sessionID = route.type === "session" ? route.sessionID : undefined;

			if (sessionID) {
				if (session?.agent !== agent) {
					await client.switchAgent({ sessionID: sessionID, agent: agent });
				}

				await client.switchModel({ sessionID: sessionID, model: model });
			} else {
				const created = await client.create({
					location: { directory: location.directory },
					agent: agent,
					model: model
				});

				sessionID = created.id;
				ctx.ui.router.navigate({ type: "session", sessionID: sessionID });
			}

			await client.prompt({
				sessionID: sessionID,
				text: input ? `${prompt}\n\n${input}` : prompt
			});
		}

		function failed(error) {
			ctx.ui.toast.show({
				title: "Cleanup failed",
				message: error instanceof Error ? error.message : String(error),
				variant: "error"
			});
		}

		function register(anchor) {
			ctx.keymap.layer(() => ({
				mode: "global",
				commands: [{
					id: "cleanup.run",
					title: "Clean up uncommitted changes and run vet without changing behavior",
					slash: { name: "cleanup", arguments: true },
					run: args => cleanup(anchor, args).catch(failed)
				}]
			}));
		}

		ctx.ui.slot({
			append: "prompt.footer",
			render(input) {
				return createMemo(() => {
					if (input.mode !== "normal") {
						return null;
					}

					const anchor = createElement("box");

					spread(anchor, {
						position: "absolute",
						width: 0,
						height: 0
					});

					register(anchor);

					return anchor;
				});
			}
		});
	}
});
