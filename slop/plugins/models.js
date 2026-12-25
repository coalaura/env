import { Plugin } from "@opencode/plugin";

const allowedModels = {
	openai: new Set([
		"gpt-6-astra",
		"gpt-6.3-astra",
		"gpt-6-luna",
		"gpt-6.1-terra",
		"gpt-6.2-sol",
	]),

	openrouter: new Set([
		"deepseek/deepseek-v4.1-flash-1017",
		"google/gemini-3.8-flash",
		"google/gemini-4-carbon",
		"google/gemini-4-neon",
		"inception/mercury-3",
		"moonshotai/kimi-k3.1-pro",
		"openai/gpt-6-luna",
		"openai/gpt-6.2-sol-flex",
		"openai/gpt-6.1-terra",
		"xiaomi/mimo-v2.6-pro",
		"z-ai/glm-5.4",
	]),
};

function requiredProvider(agent) {
	if (agent === "openai" || agent.startsWith("openai-")) {
		return "openai";
	}

	if (agent === "openrouter" || agent.startsWith("router-")) {
		return "openrouter";
	}

	if (agent === "llama.cpp") {
		return "llama.cpp";
	}
}

async function sessionAgent(ctx, sessionID) {
	const session = await ctx.session.get({ sessionID: sessionID });

	if (session.agent) {
		return session.agent;
	}

	// New sessions can leave the agent unset. OpenCode lists the active default first.
	const agents = await ctx.agent.list();

	return agents.data[0].id;
}

export default Plugin.define({
	id: "coalaura.model-filter",

	async setup(ctx) {
		await ctx.model.transform(editor => {
			for (const model of editor.list()) {
				const models = allowedModels[model.providerID];

				if (models && !models.has(model.id)) {
					editor.remove(model.providerID, model.id);
				}
			}
		});

		await ctx.session.hook("experimental.model.resolve", async event => {
			// Maintenance requests can carry a built-in agent instead of the session's agent.
			let agent = event.agent;

			if (agent === "title" || agent === "compaction" || agent === "summary") {
				agent = await sessionAgent(ctx, event.sessionID);
			}

			const provider = requiredProvider(agent);

			if (provider && event.model.providerID !== provider) {
				throw new Error(`Agent "${agent}" cannot use "${event.model.providerID}/${event.model.id}". Select a model from "${provider}".`);
			}
		});
	},
});
