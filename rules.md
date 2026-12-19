# Agent & Repository Rules

Follow these rules strictly when working on this repository alongside `README.md` and `tasks.md`.

## 1. Stack & Scope Discipline
- Keep the stack minimal: **Python 3 standard library** on the backend (`127.0.0.1`) and **vanilla HTML/CSS/JS** on the frontend (`public/`).
- Do not introduce frontend frameworks, bundlers, external JS libraries, or cloud dependencies unless explicitly requested.
- Stay focused on the MVP scope (`README.md` and `tasks.md`); do not jump ahead into Phase 5 features on your own.

## 2. Task Execution & Human Review Gate
- Work on **one task at a time** (or a small group of tiny, tightly coupled tasks if justified under Section 3) in the order defined in `tasks.md`.
- Before finishing a task, verify the changes locally (syntax checks, CLI command, or browser behavior as applicable).
- **Never mark a task as `[x]` in `tasks.md` on your own.**
- When a task (or small group) is implemented, **stop and ask the user for review** with:
  1. A brief summary of what changed.
  2. Exact steps/commands to test it (e.g., `python3 backend/server.py --project ./sample-project --port 8000`).
  3. A direct request for approval to mark that task (or tasks) as `[x]`.
- Wait for explicit user confirmation (`ok` / approved) before checking off the task(s) and moving to the next one.

## 3. Commit Policy
- **Do not create commits automatically without explicit user approval.**
- Target **one commit per completed, user-approved task** that produces actual repository changes.
- **Grouping tiny tasks:** If a task is very small or tightly coupled with the next/previous task (for example, creating `public/index.html` and `public/style.css`, or adding `.gitignore` alongside the initial skeleton), the agent **may group them into a single commit** if it considers it cleaner—just state which tasks are grouped when asking for review.
- **Exception (no-op / verification-only tasks):** If a task is purely a CLI/environment check (e.g., checking `python3 --version` or `latexmk -v`) and modifies no files, do not create an empty commit.
- Stage only files relevant to the approved task(s) (never stage `.build/`, `__pycache__/`, `.venv/`, secrets, or unrelated edits).

## 4. Commit Message Format
- Use short, imperative, English commit messages matching the repo language:
  - `chore: add project skeleton and sample LaTeX doc`
  - `feat(backend): add file tree and safe read/write endpoints`
  - `feat(backend): add locked latexmk compile endpoint`
  - `feat(ui): add 3-pane layout and Ctrl+Enter compile`

## 5. Safety & Hygiene
- Keep the server bound to `127.0.0.1` and validate all file paths against `--project` (`Path.resolve()`).
- Never rewrite `README.md`, `tasks.md`, or unrelated files unless requested as part of the current task.
