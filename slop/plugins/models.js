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
	},
});
