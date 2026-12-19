#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_PY="$SCRIPT_DIR/backend/server.py"

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  cat <<EOF
Usage:
  ./start.sh [project_dir] [port]
  ./start.sh --no-launcher [project_dir] [port]
  PROJECT=/path/to/project PORT=8080 ./start.sh
  ./start.sh --project /path/to/project --port 8080 [--launcher]

Modes:
  Default:       Opens the startup project launcher screen first
                 (Create Blank Project / Create Sample Project / Open Project).
  --no-launcher: Skips the launcher and opens the editor directly (or set LAUNCHER=0).

Defaults:
  project_dir: ./sample-project
  port:        8000
EOF
  exit 0
fi

USE_LAUNCHER="${LAUNCHER:-1}"

if [[ "${1:-}" == "--no-launcher" ]]; then
  USE_LAUNCHER=0
  shift
fi

# If raw server.py flags (e.g. --project / --port) are passed directly, forward them as-is.
if [[ "${1:-}" == -* ]]; then
  exec python3 "$SERVER_PY" "$@"
fi

PROJECT="${1:-${PROJECT:-$SCRIPT_DIR/sample-project}}"
PORT="${2:-${PORT:-8000}}"

EXTRA_ARGS=()
if [[ "$USE_LAUNCHER" != "0" ]]; then
  EXTRA_ARGS+=(--launcher)
fi

exec python3 "$SERVER_PY" --project "$PROJECT" --port "$PORT" "${EXTRA_ARGS[@]}"
