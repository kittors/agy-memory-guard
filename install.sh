#!/usr/bin/env sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PLUGIN_DIR="${ANTIGRAVITY_PLUGINS_DIR:-$HOME/.gemini/config/plugins}/agy-memory-guard"
MODE="copy"

for arg in "$@"; do
  case "$arg" in
    --link) MODE="link" ;;
    --copy) MODE="copy" ;;
    -h|--help)
      echo "Usage: sh ./install.sh [--copy | --link]"
      echo "  --copy  Copy plugin files into ~/.gemini/config/plugins/agy-memory-guard (default)"
      echo "  --link  Symlink this repository into ~/.gemini/config/plugins/agy-memory-guard (for development)"
      exit 0
      ;;
  esac
done

mkdir -p "$(dirname "$PLUGIN_DIR")"

# If the source is already the installed destination, skip copy
if [ "$SCRIPT_DIR" = "$PLUGIN_DIR" ]; then
  echo "Memory Guard is already located at $PLUGIN_DIR"
elif [ "$MODE" = "link" ]; then
  rm -rf "$PLUGIN_DIR"
  ln -s "$SCRIPT_DIR" "$PLUGIN_DIR"
  echo "Linked $SCRIPT_DIR -> $PLUGIN_DIR"
else
  rm -rf "$PLUGIN_DIR"
  mkdir -p "$PLUGIN_DIR"
  for item in plugin.json package.json LICENSE README.md README_ZH.md CHANGELOG.md install.sh uninstall.sh assets lib sidecars skills; do
    if [ -e "$SCRIPT_DIR/$item" ]; then
      cp -R "$SCRIPT_DIR/$item" "$PLUGIN_DIR/$item"
    fi
  done
  echo "Installed Memory Guard to $PLUGIN_DIR"
fi

if command -v agy >/dev/null 2>&1; then
  agy plugin validate "$PLUGIN_DIR" --strict || true
fi

echo ""
echo "Done. Existing settings (~/.gemini/antigravity/memory-guard/config.json), archives, other plugins, and conversations were preserved."
echo "Next step: Open Antigravity -> Customizations -> Memory Guard to confirm it is enabled, then restart Antigravity once after finishing your current task so the sidecar loads cleanly."
