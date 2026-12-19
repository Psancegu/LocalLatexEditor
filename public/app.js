(() => {
  "use strict";

  const projectNameEl = document.getElementById("project-name");
  const fileTreeEl = document.getElementById("file-tree");
  const refreshFilesBtn = document.getElementById("refresh-files-btn");
  const activeFileEl = document.getElementById("active-file");
  const dirtyIndicatorEl = document.getElementById("dirty-indicator");
  const editorEl = document.getElementById("editor");
  const editorNoticeEl = document.getElementById("editor-notice");
  const compileBtn = document.getElementById("compile-btn");
  const statusBadgeEl = document.getElementById("status-badge");
  const pdfViewerEl = document.getElementById("pdf-viewer");
  const pdfPlaceholderEl = document.getElementById("pdf-placeholder");
  const logPanelEl = document.getElementById("log-panel");
  const logOutputEl = document.getElementById("log-output");
  const toggleLogBtn = document.getElementById("toggle-log-btn");
  const closeLogBtn = document.getElementById("close-log-btn");

  const COLLAPSED_STORAGE_KEY = "local-latex-editor:collapsed-dirs";

  let currentProjectName = null;
  let collapsedDirs = new Set();
  let activeFilePath = null;
  let activeFileEditable = false;
  let savedContent = "";
  let isCompiling = false;

  function loadCollapsedDirs(projectName) {
    const normalized = projectName || "default";
    if (normalized === currentProjectName) {
      return;
    }
    currentProjectName = normalized;
    try {
      const raw = window.localStorage.getItem(COLLAPSED_STORAGE_KEY);
      if (!raw) {
        collapsedDirs = new Set();
        return;
      }
      const parsed = JSON.parse(raw);
      const list = parsed && Array.isArray(parsed[currentProjectName]) ? parsed[currentProjectName] : [];
      collapsedDirs = new Set(list);
    } catch {
      collapsedDirs = new Set();
    }
  }

  function saveCollapsedDirs() {
    try {
      const raw = window.localStorage.getItem(COLLAPSED_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      const map = parsed && typeof parsed === "object" ? parsed : {};
      map[currentProjectName] = Array.from(collapsedDirs);
      window.localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage errors (e.g., private browsing quota restrictions).
    }
  }

  function isDirty() {
    return activeFileEditable && editorEl.value !== savedContent;
  }

  function updateDirtyState() {
    const dirty = isDirty();
    dirtyIndicatorEl.classList.toggle("hidden", !dirty);

    const buttons = fileTreeEl.querySelectorAll(".tree-file-btn");
    for (const btn of buttons) {
      btn.classList.toggle("dirty", dirty && btn.dataset.path === activeFilePath);
    }

    if (activeFilePath) {
      document.title = `${dirty ? "● " : ""}${activeFilePath} — Local LaTeX Editor`;
    } else {
      document.title = "Local LaTeX Editor";
    }
  }

  function setStatus(state, label) {
    statusBadgeEl.className = `status-badge status-${state}`;
    statusBadgeEl.textContent = label;
  }

  function showNotice(message) {
    if (!message) {
      editorNoticeEl.textContent = "";
      editorNoticeEl.classList.add("hidden");
      return;
    }
    editorNoticeEl.textContent = message;
    editorNoticeEl.classList.remove("hidden");
  }

  function showLog(text, openPanel = true) {
    logOutputEl.textContent = text || "(no compiler output)";
    if (openPanel) {
      logPanelEl.classList.remove("hidden");
    }
    logOutputEl.scrollTop = logOutputEl.scrollHeight;
  }

  function hideLog() {
    logPanelEl.classList.add("hidden");
  }

  function showPdf() {
    pdfPlaceholderEl.classList.add("hidden");
    pdfViewerEl.classList.remove("hidden");
    pdfViewerEl.src = `/api/pdf?t=${Date.now()}`;
  }

  function clearEditor() {
    activeFilePath = null;
    activeFileEditable = false;
    savedContent = "";
    activeFileEl.textContent = "No file open";
    editorEl.value = "";
    editorEl.disabled = true;
    showNotice("");
    updateActiveHighlight();
    updateDirtyState();
  }

  function updateActiveHighlight() {
    const rows = fileTreeEl.querySelectorAll(".tree-file-row");
    for (const row of rows) {
      row.classList.toggle("active", row.dataset.path === activeFilePath);
    }
    const buttons = fileTreeEl.querySelectorAll(".tree-file-btn");
    for (const btn of buttons) {
      btn.classList.toggle("active", btn.dataset.path === activeFilePath);
    }
  }

  function renderTreeNodes(nodes, container, depth = 0) {
    for (const node of nodes) {
      if (node.type === "dir") {
        const isCollapsed = collapsedDirs.has(node.path);

        const dirWrapper = document.createElement("div");
        dirWrapper.className = "tree-dir";
        dirWrapper.dataset.path = node.path;

        const dirBtn = document.createElement("button");
        dirBtn.type = "button";
        dirBtn.className = "tree-dir-btn";
        dirBtn.style.paddingLeft = `${6 + depth * 14}px`;
        dirBtn.dataset.path = node.path;
        dirBtn.title = node.path;
        dirBtn.setAttribute("aria-expanded", String(!isCollapsed));

        const chevron = document.createElement("span");
        chevron.className = "tree-chevron";
        chevron.setAttribute("aria-hidden", "true");
        chevron.textContent = isCollapsed ? "▸" : "▾";

        const label = document.createElement("span");
        label.className = "tree-dir-name";
        label.textContent = `${node.name}/`;

        dirBtn.appendChild(chevron);
        dirBtn.appendChild(label);

        const childrenEl = document.createElement("div");
        childrenEl.className = "tree-dir-children";
        childrenEl.classList.toggle("hidden", isCollapsed);

        dirBtn.addEventListener("click", () => {
          const nowCollapsed = !collapsedDirs.has(node.path);
          if (nowCollapsed) {
            collapsedDirs.add(node.path);
          } else {
            collapsedDirs.delete(node.path);
          }
          saveCollapsedDirs();
          dirBtn.setAttribute("aria-expanded", String(!nowCollapsed));
          chevron.textContent = nowCollapsed ? "▸" : "▾";
          childrenEl.classList.toggle("hidden", nowCollapsed);
        });

        dirWrapper.appendChild(dirBtn);
        if (Array.isArray(node.children) && node.children.length > 0) {
          renderTreeNodes(node.children, childrenEl, depth + 1);
        }
        dirWrapper.appendChild(childrenEl);
        container.appendChild(dirWrapper);
      } else if (node.type === "file") {
        const row = document.createElement("div");
        row.className = "tree-file-row";
        row.dataset.path = node.path;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "tree-file-btn";
        btn.style.paddingLeft = `${20 + depth * 14}px`;
        btn.dataset.path = node.path;
        btn.title = node.path;
        btn.textContent = node.name;
        btn.addEventListener("click", () => openFile(node.path));

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "tree-delete-btn";
        delBtn.title = `Delete ${node.path}`;
        delBtn.setAttribute("aria-label", `Delete ${node.name}`);
        delBtn.textContent = "×";
        delBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          deleteFile(node.path);
        });

        row.appendChild(btn);
        row.appendChild(delBtn);
        container.appendChild(row);
      }
    }
  }

  async function loadFileTree({ openDefault = false } = {}) {
    try {
      const res = await fetch("/api/files");
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      const projectName = data.project || "Project";
      projectNameEl.textContent = projectName;
      loadCollapsedDirs(projectName);
      fileTreeEl.innerHTML = "";

      if (!Array.isArray(data.tree) || data.tree.length === 0) {
        const empty = document.createElement("div");
        empty.className = "tree-empty";
        empty.textContent = "No project files found.";
        fileTreeEl.appendChild(empty);
        return;
      }

      renderTreeNodes(data.tree, fileTreeEl);
      updateActiveHighlight();
      updateDirtyState();

      if (openDefault && !activeFilePath && Array.isArray(data.files) && data.files.length > 0) {
        const defaultFile =
          data.files.find((f) => f === "main.tex") ||
          data.files.find((f) => f.endsWith(".tex")) ||
          data.files[0];
        if (defaultFile) {
          await openFile(defaultFile);
        }
      }
    } catch (err) {
      fileTreeEl.innerHTML = "";
      const errEl = document.createElement("div");
      errEl.className = "tree-empty";
      errEl.textContent = `Failed to load files: ${err.message}`;
      fileTreeEl.appendChild(errEl);
    }
  }

  async function openFile(filePath) {
    if (filePath === activeFilePath && activeFileEditable) {
      return;
    }

    if (isDirty()) {
      try {
        await saveCurrentFile();
      } catch (err) {
        showNotice(`Could not save "${activeFilePath}" before switching: ${err.message}`);
        return;
      }
    }

    showNotice("");
    try {
      const res = await fetch(`/api/file?path=${encodeURIComponent(filePath)}`);
      const data = await res.json();

      if (!res.ok) {
        activeFilePath = filePath;
        activeFileEditable = false;
        savedContent = "";
        activeFileEl.textContent = filePath;
        editorEl.value = "";
        editorEl.disabled = true;
        updateActiveHighlight();
        updateDirtyState();
        showNotice(data.error || `Could not open ${filePath} (HTTP ${res.status}).`);
        return;
      }

      activeFilePath = data.path;
      activeFileEditable = true;
      savedContent = data.content;
      activeFileEl.textContent = data.path;
      editorEl.disabled = false;
      editorEl.value = data.content;
      updateActiveHighlight();
      updateDirtyState();
    } catch (err) {
      showNotice(`Failed to load ${filePath}: ${err.message}`);
    }
  }

  async function saveCurrentFile() {
    if (!activeFilePath || !activeFileEditable) {
      return true;
    }

    const contentToSave = editorEl.value;
    const res = await fetch("/api/file", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: activeFilePath,
        content: contentToSave,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Failed to save file (HTTP ${res.status})`);
    }
    savedContent = contentToSave;
    updateDirtyState();
    showNotice("");
    return true;
  }

  async function deleteFile(filePath) {
    const confirmed = window.confirm(
      `Delete "${filePath}" from disk? This cannot be undone.`
    );
    if (!confirmed) {
      return;
    }

    try {
      const res = await fetch(`/api/file?path=${encodeURIComponent(filePath)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Failed to delete file (HTTP ${res.status})`);
      }

      if (activeFilePath === filePath) {
        clearEditor();
      }
      await loadFileTree();
    } catch (err) {
      showNotice(`Could not delete "${filePath}": ${err.message}`);
    }
  }

  async function saveAndCompile() {
    if (isCompiling) {
      return;
    }

    isCompiling = true;
    compileBtn.disabled = true;
    setStatus("compiling", "Compiling...");
    showNotice("");

    try {
      await saveCurrentFile();

      const res = await fetch("/api/compile", { method: "POST" });
      const data = await res.json();

      if (res.status === 409) {
        setStatus("compiling", "Busy...");
        showLog(data.error || "Compilation already in progress.", true);
        return;
      }

      if (res.ok && data.ok) {
        setStatus("ok", "OK");
        showLog(data.log || "Compilation succeeded.", false);
        hideLog();
        showPdf();
      } else {
        setStatus("error", "Error");
        const details = [data.error, data.log].filter(Boolean).join("\n\n");
        showLog(details || `Compilation failed (HTTP ${res.status}).`, true);
      }
    } catch (err) {
      setStatus("error", "Error");
      showLog(`Request failed: ${err.message}`, true);
    } finally {
      isCompiling = false;
      compileBtn.disabled = false;
    }
  }

  async function checkExistingPdf() {
    try {
      const res = await fetch(`/api/pdf?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        showPdf();
      }
    } catch {
      // Ignore initial check failures; placeholder remains visible.
    }
  }

  compileBtn.addEventListener("click", () => {
    saveAndCompile();
  });

  refreshFilesBtn.addEventListener("click", () => {
    loadFileTree();
  });

  toggleLogBtn.addEventListener("click", () => {
    logPanelEl.classList.toggle("hidden");
  });

  closeLogBtn.addEventListener("click", () => {
    hideLog();
  });

  // Global keyboard shortcuts: Ctrl+Enter (Save & Compile), Ctrl+S (Save only)
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.key === "Enter") {
      e.preventDefault();
      saveAndCompile();
    } else if (e.ctrlKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      saveCurrentFile().catch((err) => showNotice(err.message));
    }
  });

  editorEl.addEventListener("input", () => {
    updateDirtyState();
  });

  // Insert two spaces on Tab inside the editor textarea
  editorEl.addEventListener("keydown", (e) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const start = editorEl.selectionStart;
      const end = editorEl.selectionEnd;
      editorEl.value =
        editorEl.value.substring(0, start) + "  " + editorEl.value.substring(end);
      editorEl.selectionStart = editorEl.selectionEnd = start + 2;
      updateDirtyState();
    }
  });

  window.addEventListener("beforeunload", (e) => {
    if (isDirty()) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  loadFileTree({ openDefault: true });
  checkExistingPdf();
})();
