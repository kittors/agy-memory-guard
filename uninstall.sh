#!/usr/bin/env sh
set -eu

PLUGIN_DIR="${ANTIGRAVITY_PLUGINS_DIR:-$HOME/.gemini/config/plugins}/agy-memory-guard"
GUARD_DATA_DIR="${ANTIGRAVITY_APP_DATA_DIR:-$HOME/.gemini/antigravity}/memory-guard"
KEEP_CONFIG="0"

for arg in "$@"; do
  case "$arg" in
    --keep-config|--keep-settings) KEEP_CONFIG="1" ;;
    -h|--help)
      echo "Usage: sh ./uninstall.sh [--keep-config]"
      echo "  --keep-config  Preserve ~/.gemini/antigravity/memory-guard/config.json and metrics history"
      exit 0
      ;;
  esac
done

if [ -L "$PLUGIN_DIR" ] || [ -e "$PLUGIN_DIR" ]; then
  rm -rf "$PLUGIN_DIR"
  echo "Removed plugin directory: $PLUGIN_DIR"
else
  echo "Plugin directory not found (already removed): $PLUGIN_DIR"
fi

if [ "$KEEP_CONFIG" = "0" ] && [ -d "$GUARD_DATA_DIR" ]; then
  rm -rf "$GUARD_DATA_DIR"
  echo "Removed runtime state & config: $GUARD_DATA_DIR"
elif [ -d "$GUARD_DATA_DIR" ]; then
  echo "Preserved config & metrics at: $GUARD_DATA_DIR"
fi

echo ""
echo "Uninstall complete. Your Antigravity conversations, ~/.gemini/archive/ lossless archives, and all other plugins remain untouched."
