#!/usr/bin/env bash
# Build this plugin and copy it into the Obsidian vault.
# Usage: ./scripts/install.sh [vault-path]
set -euo pipefail
cd "$(dirname "$0")/.."

vault="${1:-${OBSIDIAN_VAULT:-$HOME/Library/CloudStorage/Dropbox/Notes}}"
dest="$vault/.obsidian/plugins/activity-timeline"

npm run build
mkdir -p "$dest"
cp main.js manifest.json styles.css "$dest/"
printf 'Installed %s into %s\n' "$(node -p "require('./manifest.json').version")" "$dest"
