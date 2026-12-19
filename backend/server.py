#!/usr/bin/env python3
"""Local LaTeX Editor HTTP server (Python standard library)."""

from __future__ import annotations

import argparse
import errno
import mimetypes
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

HOST = "127.0.0.1"
DEFAULT_PORT = 8000
REPO_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DIR = REPO_ROOT / "public"


class LocalLatexServer(ThreadingHTTPServer):
    """Threaded HTTP server holding project and static directory configuration."""

    allow_reuse_address = True

    def __init__(
        self,
        server_address: tuple[str, int],
        project_dir: Path,
        public_dir: Path,
    ) -> None:
        self.project_dir = project_dir
        self.public_dir = public_dir
        super().__init__(server_address, LocalLatexHandler)


class LocalLatexHandler(BaseHTTPRequestHandler):
    """HTTP request handler serving static files from public/."""

    server: LocalLatexServer

    def do_GET(self) -> None:
        parsed = urlsplit(self.path)
        self._serve_static(parsed.path)

    def _serve_static(self, url_path: str) -> None:
        rel = unquote(url_path).lstrip("/")
        if not rel:
            rel = "index.html"

        public_root = self.server.public_dir.resolve()
        candidate = (public_root / rel).resolve()

        if not candidate.is_relative_to(public_root) or not candidate.is_file():
            self._send_text(HTTPStatus.NOT_FOUND, "Not Found\n")
            return

        content_type, _ = mimetypes.guess_type(candidate.name)
        if not content_type:
            content_type = "application/octet-stream"
        elif content_type.startswith("text/") or content_type in (
            "application/javascript",
            "application/json",
        ):
            content_type = f"{content_type}; charset=utf-8"

        try:
            data = candidate.read_bytes()
        except OSError:
            self._send_text(HTTPStatus.INTERNAL_SERVER_ERROR, "Failed to read file\n")
            return

        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _send_text(self, status: HTTPStatus, message: str) -> None:
        body = message.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Local LaTeX Editor server bound strictly to 127.0.0.1."
    )
    parser.add_argument(
        "--project",
        required=True,
        help="Path to the local LaTeX project directory.",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=DEFAULT_PORT,
        help=f"Port to listen on (default: {DEFAULT_PORT}).",
    )
    return parser.parse_args(argv)


def validate_project_dir(project_arg: str) -> Path:
    project_path = Path(project_arg).expanduser()
    if not project_path.exists():
        print(
            f"Error: Project path does not exist: {project_arg}",
            file=sys.stderr,
        )
        sys.exit(1)
    if not project_path.is_dir():
        print(
            f"Error: Project path is not a directory: {project_arg}",
            file=sys.stderr,
        )
        sys.exit(1)
    return project_path.resolve()


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)

    if not (1 <= args.port <= 65535):
        print(
            f"Error: Port must be between 1 and 65535 (got {args.port}).",
            file=sys.stderr,
        )
        sys.exit(1)

    project_dir = validate_project_dir(args.project)
    public_dir = PUBLIC_DIR.resolve()

    if not public_dir.is_dir():
        print(
            f"Error: Static assets directory not found: {public_dir}",
            file=sys.stderr,
        )
        sys.exit(1)

    try:
        server = LocalLatexServer((HOST, args.port), project_dir, public_dir)
    except OSError as exc:
        if exc.errno == errno.EADDRINUSE:
            print(
                f"Error: Port {args.port} is already in use on {HOST}. "
                "Stop the conflicting process or choose another --port.",
                file=sys.stderr,
            )
        else:
            print(
                f"Error: Failed to bind server on {HOST}:{args.port}: "
                f"{exc.strerror or exc}",
                file=sys.stderr,
            )
        sys.exit(1)

    print(f"Local LaTeX Editor running at http://{HOST}:{args.port}")
    print(f"Project directory: {project_dir}")
    print("Press Ctrl+C to stop.")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
