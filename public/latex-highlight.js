(() => {
  "use strict";

  const KEYWORDS = new Set([
    "documentclass",
    "usepackage",
    "begin",
    "end",
    "part",
    "chapter",
    "section",
    "subsection",
    "subsubsection",
    "paragraph",
    "subparagraph",
    "title",
    "author",
    "date",
    "maketitle",
    "input",
    "include",
    "includegraphics",
    "bibliography",
    "bibliographystyle",
    "addbibresource",
    "cite",
    "citep",
    "citet",
    "ref",
    "eqref",
    "label",
    "newcommand",
    "renewcommand",
    "def",
  ]);

  const MATH_ENVS = new Set([
    "equation",
    "equation*",
    "align",
    "align*",
    "alignat",
    "alignat*",
    "gather",
    "gather*",
    "multline",
    "multline*",
    "flalign",
    "flalign*",
    "math",
    "displaymath",
  ]);

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function wrap(cls, text) {
    return `<span class="${cls}">${escapeHtml(text)}</span>`;
  }

  function highlightMathContent(content) {
    let out = "";
    let i = 0;
    const len = content.length;

    while (i < len) {
      const ch = content[i];

      if (ch === "%") {
        let end = content.indexOf("\n", i);
        if (end === -1) end = len;
        out += wrap("tok-comment", content.slice(i, end));
        i = end;
        continue;
      }

      if (ch === "\\") {
        const match = content.slice(i).match(/^\\(?:[a-zA-Z@]+\*?|[^a-zA-Z\s])/);
        if (match) {
          out += wrap("tok-cmd", match[0]);
          i += match[0].length;
          continue;
        }
      }

      if (ch === "{" || ch === "}") {
        out += wrap("tok-brace", ch);
        i += 1;
        continue;
      }

      let next = i + 1;
      while (
        next < len &&
        content[next] !== "\\" &&
        content[next] !== "%" &&
        content[next] !== "{" &&
        content[next] !== "}"
      ) {
        next += 1;
      }
      out += wrap("tok-math", content.slice(i, next));
      i = next;
    }

    return out;
  }

  function findClosingDelim(text, start, delim, allowDoubleNewline) {
    let i = start;
    const len = text.length;
    const dLen = delim.length;

    while (i < len) {
      if (text[i] === "\\") {
        // Check if this is the closing delimiter itself (e.g. \] or \))
        if (text.startsWith(delim, i)) {
          return i;
        }
        i += 2;
        continue;
      }
      if (!allowDoubleNewline && text[i] === "\n" && text[i + 1] === "\n") {
        return -1;
      }
      if (text.startsWith(delim, i)) {
        return i;
      }
      i += 1;
    }
    return -1;
  }

  function highlightLatex(text) {
    let out = "";
    let i = 0;
    const len = text.length;
    let activeMathEnv = null;

    while (i < len) {
      if (activeMathEnv) {
        const endToken = `\\end{${activeMathEnv}}`;
        const endIdx = text.indexOf(endToken, i);
        if (endIdx === -1) {
          out += highlightMathContent(text.slice(i));
          break;
        }
        out += highlightMathContent(text.slice(i, endIdx));
        out +=
          wrap("tok-keyword", "\\end") +
          wrap("tok-brace", "{") +
          wrap("tok-env", activeMathEnv) +
          wrap("tok-brace", "}");
        i = endIdx + endToken.length;
        activeMathEnv = null;
        continue;
      }

      const ch = text[i];

      // Comment (% to end of line)
      if (ch === "%") {
        let end = text.indexOf("\n", i);
        if (end === -1) end = len;
        out += wrap("tok-comment", text.slice(i, end));
        i = end;
        continue;
      }

      // Display math: $$ ... $$
      if (ch === "$" && text[i + 1] === "$") {
        const closeIdx = findClosingDelim(text, i + 2, "$$", true);
        if (closeIdx !== -1) {
          out +=
            wrap("tok-math-delim", "$$") +
            highlightMathContent(text.slice(i + 2, closeIdx)) +
            wrap("tok-math-delim", "$$");
          i = closeIdx + 2;
          continue;
        }
        out += wrap("tok-math-delim", "$$");
        i += 2;
        continue;
      }

      // Inline math: $ ... $
      if (ch === "$") {
        const closeIdx = findClosingDelim(text, i + 1, "$", false);
        if (closeIdx !== -1) {
          out +=
            wrap("tok-math-delim", "$") +
            highlightMathContent(text.slice(i + 1, closeIdx)) +
            wrap("tok-math-delim", "$");
          i = closeIdx + 1;
          continue;
        }
        out += wrap("tok-math-delim", "$");
        i += 1;
        continue;
      }

      // Backslash sequences
      if (ch === "\\") {
        // \[ ... \] display math
        if (text[i + 1] === "[") {
          const closeIdx = findClosingDelim(text, i + 2, "\\]", true);
          if (closeIdx !== -1) {
            out +=
              wrap("tok-math-delim", "\\[") +
              highlightMathContent(text.slice(i + 2, closeIdx)) +
              wrap("tok-math-delim", "\\]");
            i = closeIdx + 2;
            continue;
          }
          out += wrap("tok-math-delim", "\\[");
          i += 2;
          continue;
        }

        // \( ... \) inline math
        if (text[i + 1] === "(") {
          const closeIdx = findClosingDelim(text, i + 2, "\\)", false);
          if (closeIdx !== -1) {
            out +=
              wrap("tok-math-delim", "\\(") +
              highlightMathContent(text.slice(i + 2, closeIdx)) +
              wrap("tok-math-delim", "\\)");
            i = closeIdx + 2;
            continue;
          }
          out += wrap("tok-math-delim", "\\(");
          i += 2;
          continue;
        }

        // \begin{env} / \end{env}
        const envMatch = text.slice(i).match(/^\\(begin|end)\{([^}\n]+)\}/);
        if (envMatch) {
          const cmd = envMatch[1];
          const envName = envMatch[2];
          out +=
            wrap("tok-keyword", `\\${cmd}`) +
            wrap("tok-brace", "{") +
            wrap("tok-env", envName) +
            wrap("tok-brace", "}");
          i += envMatch[0].length;
          if (cmd === "begin" && MATH_ENVS.has(envName)) {
            activeMathEnv = envName;
          }
          continue;
        }

        // General control sequence (\command or \*)
        const cmdMatch = text.slice(i).match(/^\\([a-zA-Z@]+)(\*?)/);
        if (cmdMatch) {
          const full = cmdMatch[0];
          const baseName = cmdMatch[1];
          const cls = KEYWORDS.has(baseName) ? "tok-keyword" : "tok-cmd";
          out += wrap(cls, full);
          i += full.length;
          continue;
        }

        // Escaped punctuation (\%, \\, \{, \}, \&, \_, etc.)
        if (i + 1 < len && !/\s/.test(text[i + 1])) {
          out += wrap("tok-cmd", text.slice(i, i + 2));
          i += 2;
          continue;
        }

        out += wrap("tok-cmd", "\\");
        i += 1;
        continue;
      }

      if (ch === "{" || ch === "}") {
        out += wrap("tok-brace", ch);
        i += 1;
        continue;
      }

      if (ch === "[" || ch === "]") {
        out += wrap("tok-bracket", ch);
        i += 1;
        continue;
      }

      // Plain text run
      let next = i + 1;
      while (
        next < len &&
        text[next] !== "\\" &&
        text[next] !== "%" &&
        text[next] !== "$" &&
        text[next] !== "{" &&
        text[next] !== "}" &&
        text[next] !== "[" &&
        text[next] !== "]"
      ) {
        next += 1;
      }
      out += escapeHtml(text.slice(i, next));
      i = next;
    }

    return out;
  }

  function highlightBibtex(text) {
    let out = "";
    let i = 0;
    const len = text.length;

    while (i < len) {
      const ch = text[i];

      if (ch === "%") {
        let end = text.indexOf("\n", i);
        if (end === -1) end = len;
        out += wrap("tok-comment", text.slice(i, end));
        i = end;
        continue;
      }

      if (ch === "@") {
        const entryMatch = text.slice(i).match(/^@([a-zA-Z]+)(\s*\{)([^,\n}]+)?/);
        if (entryMatch) {
          out += wrap("tok-keyword", `@${entryMatch[1]}`);
          out += wrap("tok-brace", entryMatch[2]);
          if (entryMatch[3]) {
            out += wrap("tok-env", entryMatch[3]);
          }
          i += entryMatch[0].length;
          continue;
        }
      }

      // Field name at start of line: e.g. "  author ="
      if (i === 0 || text[i - 1] === "\n") {
        const fieldMatch = text.slice(i).match(/^([ \t]*)([a-zA-Z][a-zA-Z0-9_-]*)([ \t]*)(=)/);
        if (fieldMatch) {
          out += escapeHtml(fieldMatch[1]);
          out += wrap("tok-cmd", fieldMatch[2]);
          out += escapeHtml(fieldMatch[3]);
          out += wrap("tok-brace", fieldMatch[4]);
          i += fieldMatch[0].length;
          continue;
        }
      }

      if (ch === "{" || ch === "}") {
        out += wrap("tok-brace", ch);
        i += 1;
        continue;
      }

      if (ch === '"') {
        const closeIdx = findClosingDelim(text, i + 1, '"', false);
        if (closeIdx !== -1) {
          out += wrap("tok-math", text.slice(i, closeIdx + 1));
          i = closeIdx + 1;
          continue;
        }
      }

      out += escapeHtml(ch);
      i += 1;
    }

    return out;
  }

  function highlight(text, filePath) {
    const ext = filePath && filePath.includes(".")
      ? filePath.slice(filePath.lastIndexOf(".")).toLowerCase()
      : "";

    let html;
    if (ext === ".bib") {
      html = highlightBibtex(text);
    } else if (
      ext === ".tex" ||
      ext === ".sty" ||
      ext === ".cls" ||
      ext === ".ltx" ||
      ext === ".dtx" ||
      ext === ""
    ) {
      html = highlightLatex(text);
    } else {
      html = escapeHtml(text);
    }

    // Ensure a trailing newline renders with exact matching height in <pre>
    if (text.endsWith("\n")) {
      html += " ";
    }
    return html;
  }

  window.LatexHighlighter = { highlight };
})();
