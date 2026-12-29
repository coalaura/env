#!/bin/bash

set -euo pipefail

echo "Updating configuration files..."

mkdir -p ~/.config

# bash configs
echo "Copying bash env..."

cp bash/.shenv ~/.shenv

cp bash/.bash_profile ~/.bash_profile
cp bash/.profile ~/.profile
cp bash/.bashrc ~/.bashrc
cp bash/.inputrc ~/.inputrc

# git config
if command -v git >/dev/null 2>&1; then
	echo "Copying git config..."
	cp git/.gitconfig ~/.config/.gitconfig_env
fi

# skip the rest, if connected via ssh
if [[ -n "${SSH_CLIENT:-}" ]]; then
	echo "Done."
	exit 0
fi

# rio config
if command -v rio >/dev/null 2>&1; then
	echo "Copying rio config..."

	mkdir -p ~/.config/rio/themes

	cp rio/config.toml ~/.config/rio/config.toml
	cp rio/themes/catppuccin-macchiato.toml ~/.config/rio/themes/catppuccin-macchiato.toml
fi

# starship config
if command -v starship >/dev/null 2>&1; then
	echo "Copying starship config..."
	cp starship/starship.toml ~/.config/starship.toml
fi

# opencode config
OPENCODE_DIR="$HOME/.config/opencode"

if [ -d "$OPENCODE_DIR" ]; then
    echo "Copying opencode config..."

    # non jsonc/json
    rm -f "$OPENCODE_DIR/opencode.json"
    rm -f "$OPENCODE_DIR/cli.jsonc"

    # old v1 configs
    rm -f "$OPENCODE_DIR/tui.json"
    rm -f "$OPENCODE_DIR/tui.jsonc"
    rm -f "$OPENCODE_DIR/dcp.json"
    rm -f "$OPENCODE_DIR/dcp.jsonc"

    # cleanly copy commands
    rsync -a --delete "slop/commands/" "$OPENCODE_DIR/commands/"

    # cleanly copy plugins
    rsync -a --delete "slop/plugins/" "$OPENCODE_DIR/plugins/"

    # cleanly copy skills
    rsync -a --delete "slop/skills/" "$OPENCODE_DIR/skills/"

    # copy configs
	temple slop/opencode.templ -d:b contained:false -o "$OPENCODE_DIR/opencode.jsonc"
	temple slop/opencode.templ -d:b contained:true -o "$OPENCODE_DIR/opencode.contain.jsonc"

    # copy AGENTS.md
	temple slop/AGENTS.templ -d:b contained:false -o "$OPENCODE_DIR/AGENTS.md"
	temple slop/AGENTS.templ -d:b contained:true -o "$OPENCODE_DIR/CONTAIN.md"

    cp slop/cli.json "$OPENCODE_DIR/cli.json"
fi

# contain config
cp slop/contain.yml ~/.config/contain.yml

# vscode keybinds and snippets
if [[ -d "$HOME/.config/Code/User" ]]; then
	echo "Copying vscode config..."

	cp code/keybinds.json ~/.config/Code/User/keybindings.json

	mkdir -p "$HOME/.config/Code/User/snippets"

	cp code/default.code-snippets "$HOME/.config/Code/User/snippets/default.code-snippets"
fi

# firefox config
for FIREFOX_DIR in "$HOME/.mozilla/firefox" "$HOME/.config/mozilla/firefox" "$HOME/snap/firefox/common/.mozilla/firefox" "$HOME/.var/app/org.mozilla.firefox/.mozilla/firefox"; do
	[[ -d "$FIREFOX_DIR" ]] || continue

	echo "Copying firefox config..."

	for FIREFOX_PROFILE in "$FIREFOX_DIR"/*; do
		[[ -d "$FIREFOX_PROFILE" ]] || continue

		case "${FIREFOX_PROFILE##*/}" in
			"Crash Reports"|"Pending Pings") continue ;;
		esac

		mkdir -p "$FIREFOX_PROFILE/chrome"

		cp -f firefox/userChrome.css "$FIREFOX_PROFILE/chrome/userChrome.css"
		cp -f firefox/userContent.css "$FIREFOX_PROFILE/chrome/userContent.css"
		cp -f firefox/user.js "$FIREFOX_PROFILE/user.js"
	done
done

echo "Done."
