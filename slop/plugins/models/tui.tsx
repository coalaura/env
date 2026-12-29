import { Plugin } from "@opencode/plugin/tui";
import type { Renderable, TextRenderable } from "@opentui/core";
import { createSignal, onCleanup, Show } from "solid-js";
import { agentLabel } from "./agent.js";
import { requiredProvider } from "./providers.js";

export default Plugin.define({
	id: "coalaura.model-filter",

	setup(ctx) {
		const [agent, setAgent] = createSignal("");

		function warning() {
			const provider = requiredProvider(agent()),
				selected = ctx.ui.model.current()?.providerID;

			if (provider && selected && provider !== selected) {
				return `Cannot send with ${selected}. Select ${provider} or switch agents.`;
			}
		}

		function banner() {
			return (
				<Show when={warning()}>
					{message => <text fg={ctx.theme.text.feedback.warning.base}><b>{message()}</b></text>}
				</Show>
			);
		}

		function observe(anchor: Renderable) {
			let label: TextRenderable | undefined,
				previous = "";

			// Reuse the label until OpenCode rebuilds the prompt's status row.
			function update() {
				if (!label || label.isDestroyed) {
					label = agentLabel(anchor);
				}

				const current = label?.plainText ?? "";

				if (current !== previous) {
					previous = current;
					setAgent(current.toLowerCase());
				}
			}

			ctx.renderer.addPostProcessFn(update);

			onCleanup(() => {
				ctx.renderer.removePostProcessFn(update);

				setAgent("");
			});
		}

		ctx.ui.slot({
			append: "prompt.footer",
			render(input) {
				return (
					<Show when={input.mode === "normal"}>
						<box ref={observe} position="absolute" width={0} height={0} />
					</Show>
				);
			}
		});

		ctx.ui.slot({ append: "session.composer.top", render: banner });
		ctx.ui.slot({ prepend: "home.footer", render: banner });
	}
});
