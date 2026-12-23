import { Plugin } from "@opencode/plugin";

function rejectedItem(error) {
	const response = error.response?.body;

	let detail;

	if (response) {
		try {
			const body = JSON.parse(response);

			detail = body?.error ?? body;
		} catch {
			detail = {
				message: response
			};
		}
	}

	for (const message of [detail?.message, error.message]) {
		if (typeof message !== "string") {
			continue;
		}

		const item = /encrypted content for item ['"`]?(rs_[\w-]+)['"`]? could not be verified/i.exec(message);

		if (item) {
			return {
				id: item[1]
			};
		}

		const blob = /encrypted content ['"`]?([\w+=/-]+)(?:(?:\.{3}|…)([\w+=/-]+))?['"`]? could not be verified/i.exec(message);

		if (blob) {
			return {
				start: blob[1],
				end: blob[2] ?? ""
			};
		}
	}
}

function matches(rejection, item) {
	if (rejection.id) {
		return item.id === rejection.id;
	}

	return item.blobs.some(blob => rejection.end
		? blob.startsWith(rejection.start) && blob.endsWith(rejection.end)
		: blob === rejection.start);
}

function failureKey(event) {
	return `${event.sessionID}/${event.model.providerID}/${event.model.id}`;
}

function filterReasoning(messages, failures) {
	const items = [];

	for (const message of messages) {
		if (message.role !== "assistant") {
			continue;
		}

		// One Responses reasoning item can span several summary parts.
		const groups = new Map();

		for (const part of message.content) {
			if (part.type !== "reasoning") {
				continue;
			}

			const metadata = part.native ?? part.providerMetadata,
				meta = metadata?.openai ?? metadata?.azure;

			if (!meta) {
				continue;
			}

			const key = meta.itemId || part;
			let item = groups.get(key);

			if (!item) {
				item = {
					id: meta.itemId,
					blobs: [],
					parts: []
				};

				groups.set(key, item);
				items.push(item);
			}

			item.parts.push(part);

			if (typeof meta.reasoningEncryptedContent === "string") {
				item.blobs.push(meta.reasoningEncryptedContent);
			}
		}
	}

	const omit = new Set();

	for (const rejection of failures) {
		const candidates = items.filter(item => matches(rejection, item));

		if (candidates.length === 1) {
			for (const part of candidates[0].parts) {
				omit.add(part);
			}
		}
	}

	for (const message of messages) {
		if (message.role === "assistant" && message.content.some(part => omit.has(part))) {
			message.content = message.content.filter(part => !omit.has(part));
		}
	}
}

export default Plugin.define({
	id: "coalaura.recover-encrypted-reasoning",

	async setup(ctx) {
		// V2 exposes failures separately from the outgoing messages.
		await ctx.session.hook("retry", async event => {
			const rejection = rejectedItem(event.error);

			if (!rejection) {
				return;
			}

			const key = failureKey(event),
				failures = await ctx.storage.get(key) ?? [];

			if (!failures.some(item => item.id === rejection.id && item.start === rejection.start && item.end === rejection.end)) {
				failures.push(rejection);
				await ctx.storage.set(key, failures);
			}
		});

		for (const hook of ["context", "compaction", "generate", "title"]) {
			await ctx.session.hook(hook, async event => {
				const failures = await ctx.storage.get(failureKey(event));

				if (failures) {
					filterReasoning(event.messages, failures);
				}
			});
		}
	}
});
