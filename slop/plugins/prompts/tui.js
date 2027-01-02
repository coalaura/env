import { readdirSync, readFileSync } from "node:fs";
import { Plugin } from "@opencode/plugin/tui";
import { createElement, spread } from "@opentui/solid";
import { createMemo } from "solid-js";
import { agentLabel } from "../models/agent.js";
import { requiredProvider } from "../models/providers.js";

const directory = new URL("./commands/", import.meta.url),
	commands = readdirSync(directory).filter(file => /^[a-z0-9][a-z0-9_-]*\.md$/.test(file)).sort().map(loadCommand);

const defaults = new Map([
	["openai", "openai/gpt-6.1-terra"],
	["openrouter", "openrouter/deepseek/deepseek-v4.1-flash-1214"],
	["llama.cpp", "llama.cpp/local-model"],
	["solo", "openrouter/deepseek/deepseek-v4.1-flash-1214"],
]);

function loadCommand(file) {
	const name = file.slice(0, -3),
		source = readFileSync(new URL(file, directory), "utf8").trim(),
		newline = source.indexOf("\n"),
		title = source.slice(2, newline).trim(),
		prompt = source.slice(newline + 1).trim();

	if (!source.startsWith("# ") || newline < 0 || !title || !prompt) {
		throw new Error(`Expected a title and prompt in ${file}`);
	}

	return {
		name: name,
		label: `${name[0].toUpperCase()}${name.slice(1)}`,
		title: title,
		prompt: prompt
	};
}

function formatPrompt(prompt, input) {
	if (prompt.includes("$ARGUMENTS")) {
		return prompt.replaceAll("$ARGUMENTS", () => input);
	}

	return input ? `${prompt}\n\n${input}` : prompt;
}

export default Plugin.define({
	id: "coalaura.prompts",

	setup(ctx) {
		async function run(anchor, command, input = "") {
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
				preferred = defaults.get(agent) ?? "",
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
				throw new Error(`No ${command.name} models available for ${agent}`);
			}

			const model = await ctx.ui.dialog.select({
				title: `${command.label} model for ${agent}`,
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
				text: formatPrompt(command.prompt, input)
			});
		}

		function failed(command, error) {
			ctx.ui.toast.show({
				title: `${command.label} failed`,
				message: error instanceof Error ? error.message : String(error),
				variant: "error"
			});
		}

		function register(anchor) {
			ctx.keymap.layer(() => ({
				mode: "global",
				commands: commands.map(command => ({
					id: `${command.name}.run`,
					title: command.title,
					slash: { name: command.name, arguments: true },
					run: args => run(anchor, command, args).catch(error => failed(command, error))
				}))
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
