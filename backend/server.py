#!/usr/bin/env python3
"""Local LaTeX Editor HTTP server (Python standard library)."""

from __future__ import annotations

import argparse
import errno
import json
import mimetypes
import shutil
import subprocess
import sys
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

HOST = "127.0.0.1"
DEFAULT_PORT = 8000
MAX_REQUEST_BYTES = 10 * 1024 * 1024  # 10 MB
COMPILE_TIMEOUT_SECONDS = 60
LOG_TAIL_CHARS = 16000
MAIN_TEX_FILE = "main.tex"
BUILD_DIR_NAME = ".build"
DEFAULT_COMPILER = "pdflatex"
ALLOWED_COMPILERS: dict[str, list[str]] = {
    "pdflatex": ["-pdf"],
    "lualatex": ["-lualatex"],
}
REPO_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DIR = REPO_ROOT / "public"
SAMPLE_PROJECT_DIR = REPO_ROOT / "sample-project"

EXCLUDED_DIRS = {".build", "__pycache__", ".git", ".venv"}
EXCLUDED_SUFFIXES = {
    ".aux",
    ".log",
    ".fdb_latexmk",
    ".fls",
    ".out",
    ".toc",
    ".lof",
    ".lot",
    ".bbl",
    ".blg",
    ".nav",
    ".snm",
    ".vrb",
    ".synctex.gz",
    ".pdf",
}


class PathValidationError(Exception):
    """Raised when a requested path is invalid or escapes the project root."""

    def __init__(self, message: str, status: HTTPStatus = HTTPStatus.BAD_REQUEST) -> None:
        super().__init__(message)
        self.status = status


def resolve_project_path(project_dir: Path, raw_path: str) -> Path:
    """Resolve a relative path safely inside project_dir, blocking traversal."""
    if not raw_path or "\x00" in raw_path:
        raise PathValidationError("Invalid file path.", HTTPStatus.BAD_REQUEST)

    rel = Path(raw_path)
    if rel.is_absolute():
        raise PathValidationError(
            "Absolute paths are not allowed.", HTTPStatus.FORBIDDEN
        )

    root = project_dir.resolve()
    candidate = (root / rel).resolve()

    if not candidate.is_relative_to(root):
        raise PathValidationError(
            "Access denied: path escapes project directory.", HTTPStatus.FORBIDDEN
        )
    if candidate == root:
        raise PathValidationError(
            "Path must refer to a file inside the project directory.",
            HTTPStatus.BAD_REQUEST,
        )
    return candidate


def _is_protected_path(project_dir: Path, target: Path) -> bool:
    """Return True if target is inside a protected/hidden/build directory or hidden file."""
    rel_parts = target.relative_to(project_dir.resolve()).parts
    return any(part in EXCLUDED_DIRS or part.startswith(".") for part in rel_parts)


def _is_excluded_file(path: Path) -> bool:
    name = path.name
    if name.startswith("."):
        return True
    if name.endswith(".synctex.gz"):
        return True
    return path.suffix.lower() in EXCLUDED_SUFFIXES


def build_file_tree(project_dir: Path) -> tuple[list[dict], list[str]]:
    """Build a sorted file tree and flat file list for project_dir."""
    root = project_dir.resolve()
    flat_files: list[str] = []

    def walk(directory: Path) -> list[dict]:
        entries: list[dict] = []
        try:
            children = sorted(
                directory.iterdir(),
                key=lambda p: (not p.is_dir(), p.name.lower()),
            )
        except OSError:
            return entries

        for entry in children:
            if entry.name.startswith("."):
                continue
            try:
                resolved = entry.resolve()
            except OSError:
                continue
            if not resolved.is_relative_to(root):
                continue

            rel_posix = entry.relative_to(root).as_posix()

            if entry.is_dir():
                if entry.name in EXCLUDED_DIRS:
                    continue
                sub_entries = walk(entry)
                entries.append(
                    {
                        "name": entry.name,
                        "path": rel_posix,
                        "type": "dir",
                        "children": sub_entries,
                    }
                )
            elif entry.is_file():
                if _is_excluded_file(entry):
                    continue
                flat_files.append(rel_posix)
                entries.append(
                    {
                        "name": entry.name,
                        "path": rel_posix,
                        "type": "file",
                    }
                )
        return entries

    tree = walk(root)
    return tree, flat_files


class LocalLatexServer(ThreadingHTTPServer):
    """Threaded HTTP server holding project and static directory configuration."""

    allow_reuse_address = True

    def __init__(
        self,
        server_address: tuple[str, int],
        project_dir: Path,
        public_dir: Path,
        launcher: bool = False,
    ) -> None:
        self.project_dir = project_dir
        self.public_dir = public_dir
        self.launcher_enabled = launcher
        self.launcher_pending = launcher
        self.compile_lock = threading.Lock()
        super().__init__(server_address, LocalLatexHandler)


class LocalLatexHandler(BaseHTTPRequestHandler):
    """HTTP request handler serving static files and local project APIs."""

    server: LocalLatexServer

    def do_GET(self) -> None:
        parsed = urlsplit(self.path)
        if parsed.path == "/api/project/status":
            self._handle_get_project_status()
            return
        if parsed.path == "/api/files":
            self._handle_get_files()
            return
        if parsed.path == "/api/file":
            self._handle_get_file(parsed.query)
            return
        if parsed.path == "/api/pdf":
            self._handle_get_pdf()
            return
        if parsed.path.startswith("/api/"):
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "API endpoint not found."})
            return
        self._serve_static(parsed.path)

    def do_POST(self) -> None:
        parsed = urlsplit(self.path)
        if parsed.path == "/api/project/init":
            self._handle_post_project_init()
            return
        if parsed.path == "/api/file":
            self._handle_post_file()
            return
        if parsed.path == "/api/file/create":
            self._handle_post_create_file()
            return
        if parsed.path == "/api/move":
            self._handle_post_move()
            return
        if parsed.path == "/api/compile":
            self._handle_post_compile()
            return
        self._send_json(HTTPStatus.NOT_FOUND, {"error": "API endpoint not found."})

    def do_DELETE(self) -> None:
        parsed = urlsplit(self.path)
        if parsed.path == "/api/file":
            self._handle_delete_file(parsed.query)
            return
        self._send_json(HTTPStatus.NOT_FOUND, {"error": "API endpoint not found."})

    def _handle_get_project_status(self) -> None:
        project_dir = self.server.project_dir
        exists = project_dir.exists()
        is_dir = project_dir.is_dir() if exists else False
        is_empty = True
        has_main_tex = False
        file_count = 0
        readable = True
        error_msg = None

        if exists and is_dir:
            try:
                visible_entries = [
                    p
                    for p in project_dir.iterdir()
                    if p.name not in EXCLUDED_DIRS and not p.name.startswith(".")
                ]
                is_empty = len(visible_entries) == 0
                has_main_tex = (project_dir / MAIN_TEX_FILE).is_file()
                _, flat_files = build_file_tree(project_dir)
                file_count = len(flat_files)
            except PermissionError:
                readable = False
                error_msg = f"Permission denied reading directory: {project_dir}"
            except OSError as exc:
                readable = False
                error_msg = f"Could not inspect directory: {exc.strerror or exc}"

        is_sample_project = project_dir.resolve() == SAMPLE_PROJECT_DIR.resolve()
        self._send_json(
            HTTPStatus.OK,
            {
                "launcher": self.server.launcher_enabled,
                "launcherPending": self.server.launcher_pending,
                "name": project_dir.name,
                "path": str(project_dir),
                "exists": exists,
                "isDir": is_dir,
                "isEmpty": is_empty,
                "hasMainTex": has_main_tex,
                "fileCount": file_count,
                "readable": readable,
                "isSampleProject": is_sample_project,
                "error": error_msg,
            },
        )

    def _handle_post_project_init(self) -> None:
        payload = self._read_json_body()
        if payload is None:
            return

        mode = payload.get("mode")
        overwrite = payload.get("overwrite", False)

        if mode not in ("blank", "sample", "open"):
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {"ok": False, "error": "Field 'mode' must be 'blank', 'sample', or 'open'."},
            )
            return
        if not isinstance(overwrite, bool):
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {"ok": False, "error": "Field 'overwrite' must be a boolean."},
            )
            return

        project_dir = self.server.project_dir

        if mode == "open":
            if not project_dir.exists():
                self._send_json(
                    HTTPStatus.NOT_FOUND,
                    {
                        "ok": False,
                        "code": "not_found",
                        "error": f"Directory does not exist: {project_dir}. Choose Blank or Sample project to create it.",
                    },
                )
                return
            if not project_dir.is_dir():
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"ok": False, "error": f"Path is not a directory: {project_dir}"},
                )
                return
            try:
                list(project_dir.iterdir())
            except PermissionError:
                self._send_json(
                    HTTPStatus.FORBIDDEN,
                    {"ok": False, "error": f"Permission denied opening directory: {project_dir}"},
                )
                return
            except OSError as exc:
                self._send_json(
                    HTTPStatus.INTERNAL_SERVER_ERROR,
                    {"ok": False, "error": f"Could not open directory: {exc.strerror or exc}"},
                )
                return

            self.server.launcher_pending = False
            self._send_json(
                HTTPStatus.OK,
                {"ok": True, "mode": "open", "path": str(project_dir)},
            )
            return

        if project_dir.exists() and not project_dir.is_dir():
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {"ok": False, "error": f"Target path exists and is not a directory: {project_dir}"},
            )
            return

        if mode == "blank":
            main_tex = project_dir / MAIN_TEX_FILE
            if main_tex.exists() and main_tex.is_dir():
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"ok": False, "error": f"{MAIN_TEX_FILE} exists as a directory."},
                )
                return
            if main_tex.exists() and not overwrite:
                self._send_json(
                    HTTPStatus.CONFLICT,
                    {
                        "ok": False,
                        "code": "exists",
                        "conflicts": [MAIN_TEX_FILE],
                        "error": f"{MAIN_TEX_FILE} already exists in this directory.",
                    },
                )
                return

            try:
                project_dir.mkdir(parents=True, exist_ok=True)
                main_tex.write_text("", encoding="utf-8")
            except PermissionError:
                self._send_json(
                    HTTPStatus.FORBIDDEN,
                    {"ok": False, "error": f"Permission denied writing to: {project_dir}"},
                )
                return
            except OSError as exc:
                self._send_json(
                    HTTPStatus.INTERNAL_SERVER_ERROR,
                    {"ok": False, "error": f"Failed to initialize blank project: {exc.strerror or exc}"},
                )
                return

            self.server.launcher_pending = False
            self._send_json(
                HTTPStatus.OK,
                {
                    "ok": True,
                    "mode": "blank",
                    "path": str(project_dir),
                    "created": [MAIN_TEX_FILE],
                },
            )
            return

        # mode == "sample"
        sample_root = SAMPLE_PROJECT_DIR.resolve()
        if project_dir.resolve() == sample_root:
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {
                    "ok": False,
                    "code": "same_dir",
                    "error": "Target directory is the built-in sample-project itself. Choose Open Project instead.",
                },
            )
            return

        if not sample_root.is_dir():
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"ok": False, "error": f"Built-in sample project not found: {sample_root}"},
            )
            return

        _, sample_files = build_file_tree(sample_root)
        conflicts = [
            rel for rel in sample_files if (project_dir / rel).exists()
        ]
        if conflicts and not overwrite:
            self._send_json(
                HTTPStatus.CONFLICT,
                {
                    "ok": False,
                    "code": "exists",
                    "conflicts": conflicts,
                    "error": f"Target directory already contains existing files: {', '.join(conflicts[:3])}.",
                },
            )
            return

        try:
            project_dir.mkdir(parents=True, exist_ok=True)
            copied: list[str] = []
            for rel in sample_files:
                src = sample_root / rel
                dst = project_dir / rel
                if dst.exists() and dst.is_dir():
                    self._send_json(
                        HTTPStatus.BAD_REQUEST,
                        {"ok": False, "error": f"Cannot overwrite directory with file: {rel}"},
                    )
                    return
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)
                copied.append(rel)
        except PermissionError:
            self._send_json(
                HTTPStatus.FORBIDDEN,
                {"ok": False, "error": f"Permission denied writing to: {project_dir}"},
            )
            return
        except OSError as exc:
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"ok": False, "error": f"Failed to copy sample project: {exc.strerror or exc}"},
            )
            return

        self.server.launcher_pending = False
        self._send_json(
            HTTPStatus.OK,
            {
                "ok": True,
                "mode": "sample",
                "path": str(project_dir),
                "copied": copied,
            },
        )

    def _handle_get_files(self) -> None:
        tree, flat_files = build_file_tree(self.server.project_dir)
        self._send_json(
            HTTPStatus.OK,
            {
                "project": self.server.project_dir.name,
                "tree": tree,
                "files": flat_files,
            },
        )

    def _handle_get_file(self, query_string: str) -> None:
        params = parse_qs(query_string, keep_blank_values=True)
        raw_path = params.get("path", [""])[0]
        if not raw_path:
            self._send_json(
                HTTPStatus.BAD_REQUEST, {"error": "Missing 'path' query parameter."}
            )
            return

        try:
            target = resolve_project_path(self.server.project_dir, raw_path)
        except PathValidationError as exc:
            self._send_json(exc.status, {"error": str(exc)})
            return

        if not target.exists() or not target.is_file():
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "File not found."})
            return

        try:
            content = target.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            self._send_json(
                HTTPStatus.UNSUPPORTED_MEDIA_TYPE,
                {"error": "File is not valid UTF-8 text."},
            )
            return
        except OSError as exc:
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": f"Failed to read file: {exc.strerror or exc}"},
            )
            return

        rel_path = target.relative_to(self.server.project_dir.resolve()).as_posix()
        self._send_json(HTTPStatus.OK, {"path": rel_path, "content": content})

    def _handle_post_file(self) -> None:
        payload = self._read_json_body()
        if payload is None:
            return

        raw_path = payload.get("path")
        content = payload.get("content")

        if not isinstance(raw_path, str) or not raw_path:
            self._send_json(
                HTTPStatus.BAD_REQUEST, {"error": "Field 'path' must be a non-empty string."}
            )
            return
        if not isinstance(content, str):
            self._send_json(
                HTTPStatus.BAD_REQUEST, {"error": "Field 'content' must be a string."}
            )
            return

        try:
            target = resolve_project_path(self.server.project_dir, raw_path)
        except PathValidationError as exc:
            self._send_json(exc.status, {"error": str(exc)})
            return

        if target.exists() and target.is_dir():
            self._send_json(
                HTTPStatus.BAD_REQUEST, {"error": "Target path is a directory."}
            )
            return
        if not target.parent.is_dir():
            self._send_json(
                HTTPStatus.NOT_FOUND, {"error": "Parent directory does not exist."}
            )
            return

        try:
            target.write_text(content, encoding="utf-8")
        except OSError as exc:
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": f"Failed to write file: {exc.strerror or exc}"},
            )
            return

        rel_path = target.relative_to(self.server.project_dir.resolve()).as_posix()
        self._send_json(
            HTTPStatus.OK,
            {
                "ok": True,
                "path": rel_path,
                "bytes": len(content.encode("utf-8")),
            },
        )

    def _handle_post_create_file(self) -> None:
        payload = self._read_json_body()
        if payload is None:
            return

        raw_path = payload.get("path")
        content = payload.get("content", "")

        if not isinstance(raw_path, str) or not raw_path.strip():
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {"error": "Field 'path' must be a non-empty string."},
            )
            return
        if raw_path.endswith("/") or raw_path.endswith("\\"):
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {"error": "Path must be a file path, not a directory."},
            )
            return
        if not isinstance(content, str):
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {"error": "Field 'content' must be a string."},
            )
            return

        try:
            target = resolve_project_path(self.server.project_dir, raw_path)
        except PathValidationError as exc:
            self._send_json(exc.status, {"error": str(exc)})
            return

        if _is_protected_path(self.server.project_dir, target):
            self._send_json(
                HTTPStatus.FORBIDDEN,
                {"error": "Cannot create files inside protected, hidden, or build paths."},
            )
            return

        if _is_excluded_file(target):
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {"error": "Cannot create hidden or LaTeX build artifact files."},
            )
            return

        project_root = self.server.project_dir.resolve()
        rel_path = target.relative_to(project_root).as_posix()

        if target.exists():
            self._send_json(
                HTTPStatus.CONFLICT,
                {"error": f"File already exists: {rel_path}"},
            )
            return

        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("x", encoding="utf-8") as fh:
                fh.write(content)
        except FileExistsError:
            self._send_json(
                HTTPStatus.CONFLICT,
                {"error": f"Path conflict: {rel_path}"},
            )
            return
        except OSError as exc:
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": f"Failed to create file: {exc.strerror or exc}"},
            )
            return

        self._send_json(
            HTTPStatus.CREATED,
            {
                "ok": True,
                "path": rel_path,
            },
        )

    def _handle_delete_file(self, query_string: str) -> None:
        params = parse_qs(query_string, keep_blank_values=True)
        raw_path = params.get("path", [""])[0]
        if not raw_path:
            self._send_json(
                HTTPStatus.BAD_REQUEST, {"error": "Missing 'path' query parameter."}
            )
            return

        try:
            target = resolve_project_path(self.server.project_dir, raw_path)
        except PathValidationError as exc:
            self._send_json(exc.status, {"error": str(exc)})
            return

        if _is_protected_path(self.server.project_dir, target):
            self._send_json(
                HTTPStatus.FORBIDDEN,
                {"error": "Cannot delete protected or build files."},
            )
            return

        if not target.exists():
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "File not found."})
            return
        if target.is_dir():
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {"error": "Deleting directories is not supported."},
            )
            return

        try:
            target.unlink()
        except OSError as exc:
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": f"Failed to delete file: {exc.strerror or exc}"},
            )
            return

        rel_path = target.relative_to(self.server.project_dir.resolve()).as_posix()
        self._send_json(HTTPStatus.OK, {"ok": True, "deleted": rel_path})

    def _handle_post_move(self) -> None:
        payload = self._read_json_body()
        if payload is None:
            return

        raw_source = payload.get("source")
        raw_destination = payload.get("destination")

        if not isinstance(raw_source, str) or not raw_source:
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {"error": "Field 'source' must be a non-empty string."},
            )
            return
        if not isinstance(raw_destination, str) or not raw_destination:
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {"error": "Field 'destination' must be a non-empty string."},
            )
            return

        try:
            src = resolve_project_path(self.server.project_dir, raw_source)
            dst = resolve_project_path(self.server.project_dir, raw_destination)
        except PathValidationError as exc:
            self._send_json(exc.status, {"error": str(exc)})
            return

        if _is_protected_path(self.server.project_dir, src) or _is_protected_path(
            self.server.project_dir, dst
        ):
            self._send_json(
                HTTPStatus.FORBIDDEN,
                {"error": "Cannot move to or from protected or build paths."},
            )
            return

        if not src.exists():
            self._send_json(
                HTTPStatus.NOT_FOUND, {"error": "Source file not found."}
            )
            return
        if src.is_dir():
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {"error": "Moving directories is not supported."},
            )
            return

        project_root = self.server.project_dir.resolve()
        src_rel = src.relative_to(project_root).as_posix()
        dst_rel = dst.relative_to(project_root).as_posix()

        if src == dst:
            self._send_json(
                HTTPStatus.OK,
                {
                    "ok": True,
                    "source": src_rel,
                    "destination": dst_rel,
                    "moved": False,
                },
            )
            return

        if not dst.parent.is_dir():
            self._send_json(
                HTTPStatus.NOT_FOUND,
                {"error": "Destination folder does not exist."},
            )
            return

        if dst.exists():
            self._send_json(
                HTTPStatus.CONFLICT,
                {"error": f"Destination already exists: {dst_rel}"},
            )
            return

        try:
            src.rename(dst)
        except OSError as exc:
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": f"Failed to move file: {exc.strerror or exc}"},
            )
            return

        self._send_json(
            HTTPStatus.OK,
            {
                "ok": True,
                "source": src_rel,
                "destination": dst_rel,
                "moved": True,
            },
        )

    def _handle_post_compile(self) -> None:
        payload = self._read_optional_json_body()
        if payload is None:
            return

        compiler = payload.get("compiler", DEFAULT_COMPILER)
        if not isinstance(compiler, str) or compiler not in ALLOWED_COMPILERS:
            allowed = ", ".join(ALLOWED_COMPILERS.keys())
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {
                    "ok": False,
                    "returncode": -1,
                    "error": f"Unsupported compiler '{compiler}'. Allowed values: {allowed}.",
                    "log": "",
                },
            )
            return

        if shutil.which("latexmk") is None:
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {
                    "ok": False,
                    "returncode": -1,
                    "compiler": compiler,
                    "error": "latexmk not found on PATH. Install TeX Live and latexmk.",
                    "log": "",
                },
            )
            return

        if shutil.which(compiler) is None:
            hint = " (e.g. sudo apt install texlive-luatex)" if compiler == "lualatex" else ""
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {
                    "ok": False,
                    "returncode": -1,
                    "compiler": compiler,
                    "error": f"Compiler '{compiler}' is not installed or not on PATH{hint}.",
                    "log": "",
                },
            )
            return

        if not self.server.compile_lock.acquire(blocking=False):
            self._send_json(
                HTTPStatus.CONFLICT,
                {
                    "ok": False,
                    "busy": True,
                    "compiler": compiler,
                    "error": "Compilation already in progress.",
                },
            )
            return

        try:
            project_root = self.server.project_dir.resolve()
            main_tex = project_root / MAIN_TEX_FILE
            if not main_tex.is_file():
                self._send_json(
                    HTTPStatus.NOT_FOUND,
                    {
                        "ok": False,
                        "returncode": -1,
                        "compiler": compiler,
                        "error": f"{MAIN_TEX_FILE} not found in project directory.",
                        "log": "",
                    },
                )
                return

            cmd = [
                "latexmk",
                *ALLOWED_COMPILERS[compiler],
                "-interaction=nonstopmode",
                f"-outdir={BUILD_DIR_NAME}",
                MAIN_TEX_FILE,
            ]
            try:
                proc = subprocess.run(
                    cmd,
                    cwd=project_root,
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    timeout=COMPILE_TIMEOUT_SECONDS,
                )
            except FileNotFoundError:
                self._send_json(
                    HTTPStatus.INTERNAL_SERVER_ERROR,
                    {
                        "ok": False,
                        "returncode": -1,
                        "compiler": compiler,
                        "error": "latexmk not found on PATH. Install TeX Live and latexmk.",
                        "log": "",
                    },
                )
                return
            except subprocess.TimeoutExpired as exc:
                partial_out = self._combine_output(exc.stdout, exc.stderr)
                self._send_json(
                    HTTPStatus.GATEWAY_TIMEOUT,
                    {
                        "ok": False,
                        "returncode": -1,
                        "compiler": compiler,
                        "error": f"Compilation timed out after {COMPILE_TIMEOUT_SECONDS}s.",
                        "log": self._tail_text(partial_out),
                    },
                )
                return

            combined = self._combine_output(proc.stdout, proc.stderr)
            self._send_json(
                HTTPStatus.OK,
                {
                    "ok": proc.returncode == 0,
                    "returncode": proc.returncode,
                    "compiler": compiler,
                    "log": self._tail_text(combined),
                },
            )
        finally:
            self.server.compile_lock.release()

    def _handle_get_pdf(self) -> None:
        project_root = self.server.project_dir.resolve()
        pdf_path = (project_root / BUILD_DIR_NAME / "main.pdf").resolve()

        if not pdf_path.is_relative_to(project_root) or not pdf_path.is_file():
            self._send_json(
                HTTPStatus.NOT_FOUND,
                {"error": "Compiled PDF not found. Run Compile first."},
            )
            return

        try:
            data = pdf_path.read_bytes()
        except OSError as exc:
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": f"Failed to read compiled PDF: {exc.strerror or exc}"},
            )
            return

        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "application/pdf")
        self.send_header("Content-Disposition", 'inline; filename="main.pdf"')
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    @staticmethod
    def _combine_output(stdout: str | bytes | None, stderr: str | bytes | None) -> str:
        parts: list[str] = []
        for chunk in (stdout, stderr):
            if not chunk:
                continue
            if isinstance(chunk, bytes):
                parts.append(chunk.decode("utf-8", errors="replace"))
            else:
                parts.append(chunk)
        return "\n".join(parts).strip()

    @staticmethod
    def _tail_text(text: str) -> str:
        if len(text) <= LOG_TAIL_CHARS:
            return text
        return "...(truncated)...\n" + text[-LOG_TAIL_CHARS:]

    def _read_optional_json_body(self) -> dict | None:
        raw_length = self.headers.get("Content-Length")
        if raw_length is None or raw_length.strip() in ("", "0"):
            return {}
        return self._read_json_body()

    def _read_json_body(self) -> dict | None:
        raw_length = self.headers.get("Content-Length")
        if raw_length is None:
            self._send_json(
                HTTPStatus.LENGTH_REQUIRED, {"error": "Missing Content-Length header."}
            )
            return None

        try:
            length = int(raw_length)
        except ValueError:
            self._send_json(
                HTTPStatus.BAD_REQUEST, {"error": "Invalid Content-Length header."}
            )
            return None

        if length < 0 or length > MAX_REQUEST_BYTES:
            self._send_json(
                HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
                {"error": "Request body is too large."},
            )
            return None

        raw_body = self.rfile.read(length)
        try:
            data = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send_json(
                HTTPStatus.BAD_REQUEST, {"error": "Request body must be valid JSON."}
            )
            return None

        if not isinstance(data, dict):
            self._send_json(
                HTTPStatus.BAD_REQUEST, {"error": "JSON body must be an object."}
            )
            return None
        return data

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

    def _send_json(self, status: HTTPStatus, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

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
    parser.add_argument(
        "--launcher",
        action="store_true",
        help="Show the project launcher screen on startup (allows non-existent target dir).",
    )
    return parser.parse_args(argv)


def validate_project_dir(project_arg: str, allow_missing: bool = False) -> Path:
    project_path = Path(project_arg).expanduser()
    if not project_path.exists():
        if allow_missing:
            return project_path.resolve()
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

    project_dir = validate_project_dir(args.project, allow_missing=args.launcher)
    public_dir = PUBLIC_DIR.resolve()

    if not public_dir.is_dir():
        print(
            f"Error: Static assets directory not found: {public_dir}",
            file=sys.stderr,
        )
        sys.exit(1)

    try:
        server = LocalLatexServer(
            (HOST, args.port), project_dir, public_dir, launcher=args.launcher
        )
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
