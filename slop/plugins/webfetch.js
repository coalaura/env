export default {
	id: "coalaura.webfetch",

	async setup(ctx) {
		await ctx.permission.hook("evaluate", (event) => {
			if (event.action !== "webfetch" || event.effect === "deny") {
				return;
			}

			const method = event.metadata?.method;

			event.effect = ["GET", "HEAD"].includes(method) ? "allow" : "ask";
		});
	}
}
