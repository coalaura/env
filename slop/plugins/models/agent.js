// OpenCode keeps agent switches local until submit. The prompt's status row
// shows that draft selection even when the session still has the old agent.
export function agentLabel(anchor) {
	const prompt = anchor.parent?.parent,
		content = prompt?.getChildren()[0]?.getChildren()[0],
		status = content?.getChildren().at(-1)?.getChildren()[0],
		label = status?.getChildren()[0];

	if (label && "plainText" in label) {
		return label;
	}
}
