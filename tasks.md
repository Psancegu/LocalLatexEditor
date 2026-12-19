# Tasks & Build Order

Build the project incrementally with **Python (standard library)** on the backend and **vanilla HTML/CSS/JS** on the frontend. Finish and verify each phase before moving to the next.

## Phase 1: Project Setup & Sample Document
- [x] Create the folder structure: `backend/`, `public/`, `sample-project/`.
- [x] Add `sample-project/main.tex` with a minimal compilable document.
- [x] Add `.gitignore` ignoring `.build/`, `__pycache__/`, `.venv/`, `*.aux`, `*.log`, `*.pdf`, `*.fdb_latexmk`, and `*.fls`.
- [x] Verify `python3 --version`, `pdflatex --version`, and `latexmk -v` on Linux.

## Phase 2: Python Local Backend (`backend/server.py`)
- [ ] Implement CLI argument parsing (`--project`, `--port`, defaulting host to `127.0.0.1`).
- [ ] Handle missing `--project` paths and busy ports with clear console error messages instead of raw tracebacks.
- [ ] Verify the exact Quick Start CLI works: `python3 backend/server.py --project ./sample-project --port 8000`.
- [ ] Serve static files from `public/` (`index.html`, `style.css`, `app.js`).
- [ ] Add path validation helper using `pathlib.Path.resolve()` to block directory traversal outside `--project`.
- [ ] Implement `GET /api/files` returning the file tree (excluding `.build/` and hidden/build artifacts).
- [ ] Implement `GET /api/file?path=...` to read UTF-8 text files safely.
- [ ] Implement `POST /api/file` to write edits back to disk safely.
- [ ] Implement `POST /api/compile`:
  - Guard with a `threading.Lock` (return `409 Conflict` or busy status if a compile is already running).
  - Run `latexmk -pdf -interaction=nonstopmode -outdir=.build main.tex` with `cwd=project_dir` and a reasonable timeout.
  - Return JSON with `ok`, `returncode`, and tail of `stdout`/`stderr`/log.
- [ ] Implement `GET /api/pdf` serving `.build/main.pdf` with `Cache-Control: no-store`.

## Phase 3: Minimal 3-Pane Frontend (`public/`)
- [ ] Create `public/index.html` and `public/style.css` using CSS Grid/Flexbox:
  - Left: file sidebar.
  - Center: code editor (`<textarea>` first).
  - Right: toolbar (**Compile** button + status badge) and `<iframe id="pdf-viewer">`.
- [ ] Create `public/app.js`:
  - Fetch `/api/files` on load and render clickable file items.
  - Open files via `/api/file?path=...` and track active file path.
  - Save current file via `POST /api/file` before compiling.
  - Bind both the **Compile** button and `Ctrl + Enter` (`keydown` with `e.ctrlKey && e.key === "Enter"`) to save and call `POST /api/compile`.
  - Reload `<iframe id="pdf-viewer">` with a cache-busting query string (`?t=...`) on success.
  - Display error status and log output when compilation fails.

## Phase 4: Polish & Reliability
- [ ] Show an unsaved indicator on the active file and warn before switching files if dirty.
- [ ] Add a `start.sh` or `Makefile` that runs `python3 backend/server.py --project ./sample-project --port 8000` (with configurable overrides).
- [ ] Test on a real multi-file LaTeX project (`\input{}`, bibliography, images).
- [ ] Add a screenshot or short GIF of the 3-pane UI to `README.md`.

## Phase 5: Optional Future Ideas (Post-MVP)
- [ ] Replace `<textarea>` with CodeMirror 6 (kept minimal, no bundler).
- [ ] Allow selecting the main `.tex` entry file from the UI.
- [ ] Parse basic `file:line` error hints from the compiler output.
- [ ] Support creating, renaming, and deleting project files from the sidebar.
