# Local LaTeX Editor

A lightweight, local-first web editor for **TeX Live** on Linux, built with **vanilla HTML/CSS/JS** and a **Python backend**. Designed to avoid losing work to closed browser tabs or cloud outages—your `.tex` files stay on disk, Git-friendly, and ready to compile offline.

![Local LaTeX Editor 3-pane UI](docs/screenshot.png)

## Features (MVP)

- **File sidebar:** Browse, open, and save project files (`.tex`, `.bib`, images, etc.) directly from a local folder.
- **Code editor:** Left-hand editor with `Ctrl + Enter` shortcut to save and compile immediately.
- **Live PDF preview:** Right-hand panel with a manual **Compile** button, compilation status (`Compiling...` / `OK` / `Error`), and embedded PDF viewer.
- **Clean builds:** Auxiliary files (`.aux`, `.log`, `.fdb_latexmk`, etc.) are routed into a separate `.build/` directory so your project stays tidy.
- **Safe compilation:** Uses a lock in Python so pressing `Ctrl + Enter` repeatedly won't spawn overlapping `latexmk` processes.
- **Zero-framework stack:** No React/Vue/Node build chains—just Python serving static files and API endpoints on `127.0.0.1`.

## Features (MVP v2)

- **Interactive file tree (Overleaf-style sidebar):**
  - Expand and collapse folders in the project hierarchy.
  - Delete files directly from the sidebar (with confirmation).
  - Move files into and out of folders via drag-and-drop (or a move action).
- **Compiler switcher:** Toggle between **`pdflatex`** and **`lualatex`** directly from the toolbar before compiling (`latexmk -pdf` vs. `latexmk -lualatex`).
- **LaTeX syntax highlighting:** Replace the plain `<textarea>` with a lightweight syntax-highlighted editor (e.g., CodeMirror) supporting LaTeX commands, comments, and math environments while keeping `Ctrl + Enter` compilation.

## Features (MVP v3)

- **Create blank LaTeX files:** Add new empty files directly from the sidebar (`.tex`, `.bib`, `.sty`, `.cls`, or any other LaTeX-related file) with path validation and automatic tree refresh.
- **Project launcher on startup (`start.sh`):** When launching `start.sh` with a target directory, open a lightweight startup screen first with three actions:
  - **Blank project:** Creates an empty `main.tex` in the target directory and opens the editor.
  - **Create sample project:** Copies the included `sample-project` files into the target directory and opens the editor.
  - **Open project:** Opens the editor directly against the target directory without modifying existing files.

## Architecture

- **Frontend:** Vanilla HTML, CSS, and JavaScript (`public/`).
- **Backend:** Python 3 HTTP server (`backend/server.py`, standard library first) bound strictly to `127.0.0.1` to avoid CORS issues and keep setup minimal.
- **Compiler:** `latexmk -pdf -interaction=nonstopmode -outdir=.build main.tex`.

> *Note: The focus of this project is the local file workflow and reliable TeX Live compilation. The web UI is intentionally minimal (and assisted with AI/templates) rather than built with a frontend framework.*

## Prerequisites (Linux)

- **Python 3.10+**
- **TeX Live** with `latexmk` installed:
  - Debian/Ubuntu: `sudo apt install texlive-full latexmk` (or a lighter scheme like `texlive-latex-extra`)
  - Arch: `sudo pacman -S texlive-core texlive-latexextra`

## Quick Start

1. Clone this repository:
   ```bash
   git clone https://github.com/Psancegu/LocalLatexEditor.git
   cd LocalLatexEditor
   ```
2. Launch with `start.sh` (defaults to `./sample-project` on port `8000`, or pass any target folder—even one that doesn't exist yet):
   ```bash
   ./start.sh ~/Documents/my-latex-project
   # optional custom port:
   ./start.sh ~/Documents/my-latex-project 8080
   ```
   Open `http://127.0.0.1:8000` in your browser to see the startup launcher screen where you can **Create Blank Project**, **Create Sample Project**, or **Open Project**.

3. Or skip the launcher and enter the editor directly:
   ```bash
   ./start.sh --no-launcher ./sample-project 8000
   # or run the Python server directly:
   python3 backend/server.py --project ./sample-project --port 8000
   ```
4. Edit your `.tex` files and press `Ctrl + Enter` (or click **Compile**) to build `.build/main.pdf`.
