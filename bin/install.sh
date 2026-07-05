#!/bin/bash
# install.sh — install the review-panel workflow for the senior-code-review plugin
# Copies bundled workflow scripts into the user workflow registry (~/.claude/workflows/),
# because Claude Code plugins do not (yet) load a workflows/ directory natively.
# Responsibilities:
#   - resolve the plugin root (CLAUDE_PLUGIN_ROOT or relative to this script)
#   - idempotently copy workflows/*.js into ~/.claude/workflows/
#   - report what was installed vs already current
set -euo pipefail

PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
WORKFLOWS_DIR="${HOME}/.claude/workflows"

mkdir -p "$WORKFLOWS_DIR"
for src in "$PLUGIN_ROOT"/workflows/*.js; do
  name="$(basename "$src")"
  dest="$WORKFLOWS_DIR/$name"
  if [ -f "$dest" ] && cmp -s "$src" "$dest"; then
    echo "= $name already current"
  else
    cp "$src" "$dest"
    echo "+ $name installed to $WORKFLOWS_DIR"
  fi
done
echo "done — new workflows register at next session start"
