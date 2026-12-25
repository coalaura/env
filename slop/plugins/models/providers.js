export function requiredProvider(agent) {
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
