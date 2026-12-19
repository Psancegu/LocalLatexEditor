# Tasks & Build Order

Build the project incrementally with **Python (standard library)** on the backend and **vanilla HTML/CSS/JS** on the frontend. Finish and verify each phase before moving to the next.

## Phase 1: Project Setup & Sample Document
- [x] Create the folder structure: `backend/`, `public/`, `sample-project/`.
- [x] Add `sample-project/main.tex` with a minimal compilable document.
- [x] Add `.gitignore` ignoring `.build/`, `__pycache__/`, `.venv/`, `*.aux`, `*.log`, `*.pdf`, `*.fdb_latexmk`, and `*.fls`.
- [x] Verify `python3 --version`, `pdflatex --version`, and `latexmk -v` on Linux.

## Phase 2: Python Local Backend (`backend/server.py`)
- [x] Implement CLI argument parsing (`--project`, `--port`, defaulting host to `127.0.0.1`).
- [x] Handle missing `--project` paths and busy ports with clear console error messages instead of raw tracebacks.
- [x] Verify the exact Quick Start CLI works: `python3 backend/server.py --project ./sample-project --port 8000`.
- [x] Serve static files from `public/` (`index.html`, `style.css`, `app.js`).
- [x] Add path validation helper using `pathlib.Path.resolve()` to block directory traversal outside `--project`.
- [x] Implement `GET /api/files` returning the file tree (excluding `.build/` and hidden/build artifacts).
- [x] Implement `GET /api/file?path=...` to read UTF-8 text files safely.
- [x] Implement `POST /api/file` to write edits back to disk safely.
- [x] Implement `POST /api/compile`:
  - Guard with a `threading.Lock` (return `409 Conflict` or busy status if a compile is already running).
  - Run `latexmk -pdf -interaction=nonstopmode -outdir=.build main.tex` with `cwd=project_dir` and a reasonable timeout.
  - Return JSON with `ok`, `returncode`, and tail of `stdout`/`stderr`/log.
- [x] Implement `GET /api/pdf` serving `.build/main.pdf` with `Cache-Control: no-store`.

## Phase 3: Minimal 3-Pane Frontend (`public/`)
- [x] Create `public/index.html` and `public/style.css` using CSS Grid/Flexbox:
  - Left: file sidebar.
  - Center: code editor (`<textarea>` first).
  - Right: toolbar (**Compile** button + status badge) and `<iframe id="pdf-viewer">`.
- [x] Create `public/app.js`:
  - Fetch `/api/files` on load and render clickable file items.
  - Open files via `/api/file?path=...` and track active file path.
  - Save current file via `POST /api/file` before compiling.
  - Bind both the **Compile** button and `Ctrl + Enter` (`keydown` with `e.ctrlKey && e.key === "Enter"`) to save and call `POST /api/compile`.
  - Reload `<iframe id="pdf-viewer">` with a cache-busting query string (`?t=...`) on success.
  - Display error status and log output when compilation fails.

## Phase 4: Polish & Reliability
- [x] Show an unsaved indicator on the active file and warn before switching files if dirty.
- [x] Add a `start.sh` or `Makefile` that runs `python3 backend/server.py --project ./sample-project --port 8000` (with configurable overrides).
- [x] Test on a real multi-file LaTeX project (`\input{}`, bibliography, images).
- [x] Add a screenshot or short GIF of the 3-pane UI to `README.md`.

## Phase 5: Sidebar File Management (Overleaf-Style)
- [x] Update the file tree UI in `public/app.js` and `public/style.css` to support expanding and collapsing folders (preserving open/closed state during reloads).
- [x] Add `DELETE /api/file?path=...` in `backend/server.py` (with `Path.resolve()` validation to prevent deleting outside `--project` or deleting `.build/`).
- [x] Add a delete button/action in the sidebar with a confirmation dialog; clear the editor if the active file is deleted.
- [x] Add `POST /api/move` in `backend/server.py` to safely move files into or out of folders (validating both source and destination paths, and rejecting overwrites).
- [x] Implement drag-and-drop (or a quick move menu) in the sidebar so users can move files between folders and the project root, then refresh the tree.

## Phase 6: Compiler Switcher (`pdflatex` / `lualatex`)
- [x] Check in `backend/server.py` that `lualatex` is available on the system and return a clear error if the user selects it without having it installed.
- [x] Update `POST /api/compile` to accept an optional `compiler` field (`"pdflatex"` or `"lualatex"`), strictly allowlisted:
  - `pdflatex` -> `latexmk -pdf -interaction=nonstopmode -outdir=.build main.tex`
  - `lualatex` -> `latexmk -lualatex -interaction=nonstopmode -outdir=.build main.tex`
- [x] Add a compiler selector dropdown/toggle button next to the **Compile** button in `public/index.html` and send the selected compiler from `public/app.js`.
- [x] Persist the selected compiler in `localStorage` so it stays selected across page reloads.

## Phase 7: LaTeX Syntax Highlighting
- [x] Choose a lightweight, bundler-free highlighting approach (recommended: **CodeMirror** loaded from a local vendor file in `public/vendor/` to stay 100% offline, or a simple transparent `<textarea>` + highlighted `<pre>` overlay).
- [x] Integrate the highlighted editor into the center pane while preserving:
  - Loading/saving file contents cleanly.
  - Unsaved changes indicator (dirty state).
  - `Ctrl + Enter` shortcut to save and compile.
- [x] Match the editor colors with the existing UI theme in `public/style.css`.
- [x] Test editing, scrolling, copy/paste, and compiling on a multi-file `.tex` document.

## Phase 8: Create Blank Files from the Sidebar
- [x] Add a **New File** button in the sidebar toolbar that prompts for a filename/relative path (supporting `.tex`, `.bib`, `.sty`, `.cls`, and other text/LaTeX extensions).
- [x] Add `POST /api/file/create` (or extend `POST /api/file` with a `create_only` / `overwrite: false` flag) in `backend/server.py` using `Path.resolve()` validation to block directory traversal and reject existing files.
- [x] Create parent subdirectories if needed (inside `--project`, excluding `.build/`) and open the newly created empty file in the editor.
- [x] Refresh the file tree and preserve folder expand/collapse state.

## Phase 9: Project Launcher Screen (`start.sh` Flow)
- [x] Update `start.sh` so it passes the target directory to the backend/launcher (supporting both a launcher mode and direct CLI overrides if needed).
- [x] Add backend endpoints to inspect project state and initialize it safely:
  - `GET /api/project/status` (checks whether the target folder exists, is empty, or already has `main.tex`).
  - `POST /api/project/init` accepting `mode`:
    - `"blank"`: creates an empty `main.tex` (without overwriting existing files unless explicitly allowed).
    - `"sample"`: copies `sample-project/` contents into the target directory.
    - `"open"`: performs no filesystem writes.
- [x] Build a minimal startup/launcher view in `public/` shown before entering the 3-pane editor when launched via `start.sh`, with three clear buttons:
  - **Create Blank Project** (empty `main.tex`)
  - **Create Sample Project** (copies `sample-project`)
  - **Open Project** (enters editor untouched)
- [x] Handle edge cases cleanly: non-existent target directory, permission errors, and accidental overwrites (show a confirmation if `main.tex` already exists when choosing blank/sample).
- [x] Update `README.md` Quick Start instructions to document the `start.sh` launcher workflow alongside the direct `python3 backend/server.py` command.
