#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_PY="$SCRIPT_DIR/backend/server.py"

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  cat <<EOF
Usage:
  ./start.sh [project_dir] [port]
  PROJECT=/path/to/project PORT=8080 ./start.sh
  ./start.sh --project /path/to/project --port 8080

Defaults:
  project_dir: ./sample-project
  port:        8000
EOF
  exit 0
fi

# If flags (e.g. --project / --port) are passed directly, forward them as-is.
if [[ "${1:-}" == -* ]]; then
  exec python3 "$SERVER_PY" "$@"
fi

PROJECT="${1:-${PROJECT:-$SCRIPT_DIR/sample-project}}"
PORT="${2:-${PORT:-8000}}"

exec python3 "$SERVER_PY" --project "$PROJECT" --port "$PORT"
