import { Plugin } from "@opencode/plugin/tui";
import { CliRenderEvents, RendererControlState } from "@opentui/core";
import { createEffect, createMemo, createRoot, onCleanup } from "solid-js";

function label(value) {
	return (value ?? "").replace(/[\s\p{Cc}\p{Bidi_Control}]+/gu, " ").trim();
}

function folderName(path) {
	return label(path?.match(/([^\\/]+)[\\/]*$/)?.[1]);
}

function projectName(context, session) {
	const location = session?.location ?? context.location ?? context.data.location.default(),
		projectID = session?.projectID ?? location.project?.id,
		project = projectID ? context.data.project.get(projectID) : undefined,
		root = project?.canonical ?? location.project?.canonical;

	return label(project?.name) || folderName(root) || folderName(location.directory) || "OpenCode";
}

function statusIcon(sessions, session) {
	if (sessions.permission.list(session.id)?.length) {
		return "[!]";
	}

	if (sessions.form.list(session.id, session.location)?.length) {
		return "[?]";
	}

	if (sessions.status(session.id) === "running") {
		return "[···]";
	}

	switch (session.outcome) {
		case "succeeded":
			return "[OK]";
		case "failed":
			return "[X]";
		case "interrupted":
			return "[-]";
		default:
			return "";
	}
}

function terminalTitle(context) {
	const route = context.ui.router.current();

	if (route.type !== "session") {
		const page = route.type === "home" ? "Home" : label(route.name);

		return `-- ${projectName(context)} | ${page}`;
	}

	const sessions = context.data.session,
		session = sessions.get(route.sessionID);

	if (!session) {
		return `.. ${projectName(context)}`;
	}

	const icon = statusIcon(sessions, session),
		title = label(session.title) || (session.parentID ? "Child session" : "New session");

	return `${icon ? `${icon} ` : ""}${projectName(context, session)} | ${title}`;
}

function writeTitle(renderer, title) {
	if (renderer.isDestroyed || renderer.controlState === RendererControlState.EXPLICIT_SUSPENDED) {
		return;
	}

	renderer.setTerminalTitle(title);
}

export default Plugin.define({
	id: "terminal-title",
	setup(context) {
		const { renderer } = context;

		return createRoot((dispose) => {
			const title = createMemo(() => terminalTitle(context)),
				refresh = () => writeTitle(renderer, title());

			createEffect(refresh);
			renderer.on(CliRenderEvents.FOCUS, refresh);

			// OpenTUI resumes stdin after returning from an external editor.
			renderer.stdin.on("resume", refresh);

			onCleanup(() => {
				renderer.off(CliRenderEvents.FOCUS, refresh);
				renderer.stdin.off("resume", refresh);

				writeTitle(renderer, "");
			});

			return dispose;
		});
	}
});
