(() => {
  "use strict";

  const launcherScreenEl = document.getElementById("launcher-screen");
  const launcherPathEl = document.getElementById("launcher-path");
  const launcherStatusPillEl = document.getElementById("launcher-status-pill");
  const launcherErrorEl = document.getElementById("launcher-error");
  const launcherBlankBtn = document.getElementById("launcher-blank-btn");
  const launcherSampleBtn = document.getElementById("launcher-sample-btn");
  const launcherOpenBtn = document.getElementById("launcher-open-btn");
  const launcherSampleDescEl = document.getElementById("launcher-sample-desc");
  const launcherOpenDescEl = document.getElementById("launcher-open-desc");
  const appShellEl = document.getElementById("app-shell");

  const projectNameEl = document.getElementById("project-name");
  const newFileBtn = document.getElementById("new-file-btn");
  const newFileFormEl = document.getElementById("new-file-form");
  const newFileInputEl = document.getElementById("new-file-input");
  const cancelNewFileBtn = document.getElementById("cancel-new-file-btn");
  const newFileErrorEl = document.getElementById("new-file-error");
  const rootDropZoneEl = document.getElementById("root-drop-zone");
  const fileTreeEl = document.getElementById("file-tree");
  const refreshFilesBtn = document.getElementById("refresh-files-btn");
  const activeFileEl = document.getElementById("active-file");
  const dirtyIndicatorEl = document.getElementById("dirty-indicator");
  const editorEl = document.getElementById("editor");
  const editorHighlightEl = document.getElementById("editor-highlight");
  const editorHighlightCodeEl = document.getElementById("editor-highlight-code");
  const editorNoticeEl = document.getElementById("editor-notice");
  const compileBtn = document.getElementById("compile-btn");
  const compilerSelectEl = document.getElementById("compiler-select");
  const statusBadgeEl = document.getElementById("status-badge");
  const pdfViewerEl = document.getElementById("pdf-viewer");
  const pdfPlaceholderEl = document.getElementById("pdf-placeholder");
  const logPanelEl = document.getElementById("log-panel");
  const logOutputEl = document.getElementById("log-output");
  const toggleLogBtn = document.getElementById("toggle-log-btn");
  const closeLogBtn = document.getElementById("close-log-btn");

  const COLLAPSED_STORAGE_KEY = "local-latex-editor:collapsed-dirs";
  const COMPILER_STORAGE_KEY = "local-latex-editor:compiler";
  const ALLOWED_COMPILERS = new Set(["pdflatex", "lualatex"]);

  let currentProjectName = null;
  let collapsedDirs = new Set();
  let activeFilePath = null;
  let activeFileEditable = false;
  let savedContent = "";
  let isCompiling = false;
  let draggedFilePath = null;
  let launcherBusy = false;

  function isLauncherVisible() {
    return !launcherScreenEl.classList.contains("hidden");
  }

  function showLauncherError(message) {
    if (!message) {
      launcherErrorEl.textContent = "";
      launcherErrorEl.classList.add("hidden");
      return;
    }
    launcherErrorEl.textContent = message;
    launcherErrorEl.classList.remove("hidden");
  }

  function setLauncherBusy(busy) {
    launcherBusy = busy;
    if (busy) {
      launcherBlankBtn.disabled = true;
      launcherSampleBtn.disabled = true;
      launcherOpenBtn.disabled = true;
    }
  }

  function renderLauncherStatus(status) {
    launcherPathEl.textContent = status.path || status.name || "";
    showLauncherError(status.error || "");

    if (!status.exists) {
      launcherStatusPillEl.className = "status-badge status-compiling";
      launcherStatusPillEl.textContent = "New folder";
    } else if (!status.readable) {
      launcherStatusPillEl.className = "status-badge status-error";
      launcherStatusPillEl.textContent = "Unreadable";
    } else if (status.isEmpty) {
      launcherStatusPillEl.className = "status-badge status-idle";
      launcherStatusPillEl.textContent = "Empty folder";
    } else if (status.hasMainTex) {
      launcherStatusPillEl.className = "status-badge status-ok";
      launcherStatusPillEl.textContent = `main.tex found · ${status.fileCount} file${status.fileCount === 1 ? "" : "s"}`;
    } else {
      launcherStatusPillEl.className = "status-badge status-compiling";
      launcherStatusPillEl.textContent = `${status.fileCount} file${status.fileCount === 1 ? "" : "s"} · no main.tex`;
    }

    launcherBlankBtn.disabled = false;
    launcherSampleBtn.disabled = Boolean(status.isSampleProject);
    launcherOpenBtn.disabled = !status.exists || !status.readable;

    if (status.isSampleProject) {
      launcherSampleDescEl.textContent =
        "Target folder is already the built-in sample-project. Use Open Project instead.";
    } else {
      launcherSampleDescEl.innerHTML =
        "Copies the multi-file sample project (<code>\\input{}</code>, BibTeX, image) into this folder.";
    }

    if (!status.exists) {
      launcherOpenDescEl.textContent =
        "Folder does not exist yet — choose Blank or Sample to create it.";
    } else {
      launcherOpenDescEl.textContent =
        "Opens the editor directly without modifying existing files.";
    }
  }

  async function initProjectFromLauncher(mode, overwrite = false) {
    if (launcherBusy) {
      return;
    }

    showLauncherError("");
    setLauncherBusy(true);

    try {
      const res = await fetch("/api/project/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, overwrite }),
      });
      const data = await res.json();

      if (res.status === 409 && data.code === "exists" && !overwrite) {
        const conflictList =
          Array.isArray(data.conflicts) && data.conflicts.length > 0
            ? data.conflicts.join(", ")
            : "main.tex";
        const confirmed = window.confirm(
          `${data.error}\n\nConflicting file(s): ${conflictList}\n\nOverwrite existing file(s)?`
        );
        launcherBusy = false;
        if (confirmed) {
          await initProjectFromLauncher(mode, true);
          return;
        }
        await refreshLauncherStatus();
        return;
      }

      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Failed to initialize project (HTTP ${res.status})`);
      }

      launcherBusy = false;
      launcherScreenEl.classList.add("hidden");
      appShellEl.classList.remove("hidden");
      await enterEditor();
    } catch (err) {
      launcherBusy = false;
      await refreshLauncherStatus();
      showLauncherError(err.message);
    }
  }

  async function refreshLauncherStatus() {
    try {
      const res = await fetch("/api/project/status");
      const status = await res.json();
      if (res.ok) {
        renderLauncherStatus(status);
      }
      return status;
    } catch (err) {
      showLauncherError(`Could not inspect target folder: ${err.message}`);
      return null;
    }
  }

  async function enterEditor() {
    loadSelectedCompiler();
    await loadFileTree({ openDefault: true });
    await checkExistingPdf();
  }

  async function bootstrap() {
    try {
      const res = await fetch("/api/project/status");
      const status = await res.json();
      if (res.ok && status.launcherPending) {
        appShellEl.classList.add("hidden");
        launcherScreenEl.classList.remove("hidden");
        renderLauncherStatus(status);
        return;
      }
    } catch {
      // Fall through to editor if status endpoint is unreachable.
    }

    launcherScreenEl.classList.add("hidden");
    appShellEl.classList.remove("hidden");
    await enterEditor();
  }

  function loadSelectedCompiler() {
    try {
      const saved = window.localStorage.getItem(COMPILER_STORAGE_KEY);
      if (saved && ALLOWED_COMPILERS.has(saved)) {
        compilerSelectEl.value = saved;
      }
    } catch {
      // Ignore storage errors.
    }
  }

  function saveSelectedCompiler(compiler) {
    if (!ALLOWED_COMPILERS.has(compiler)) {
      return;
    }
    try {
      window.localStorage.setItem(COMPILER_STORAGE_KEY, compiler);
    } catch {
      // Ignore storage errors.
    }
  }

  function clearDropIndicators() {
    rootDropZoneEl.classList.remove("drop-target");
    fileTreeEl.classList.remove("drop-target-root");
    const targets = fileTreeEl.querySelectorAll(".drop-target");
    for (const el of targets) {
      el.classList.remove("drop-target");
    }
  }

  function getFileName(relPath) {
    const idx = relPath.lastIndexOf("/");
    return idx === -1 ? relPath : relPath.slice(idx + 1);
  }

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

  function syncEditorScroll() {
    editorHighlightEl.scrollTop = editorEl.scrollTop;
    editorHighlightEl.scrollLeft = editorEl.scrollLeft;
  }

  function updateEditorHighlight() {
    if (!activeFileEditable || !editorEl.value) {
      editorHighlightCodeEl.innerHTML = "";
      syncEditorScroll();
      return;
    }
    editorHighlightCodeEl.innerHTML = window.LatexHighlighter.highlight(
      editorEl.value,
      activeFilePath
    );
    syncEditorScroll();
  }

  function clearEditor() {
    activeFilePath = null;
    activeFileEditable = false;
    savedContent = "";
    activeFileEl.textContent = "No file open";
    editorEl.value = "";
    editorEl.disabled = true;
    updateEditorHighlight();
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

        dirWrapper.addEventListener("dragover", (e) => {
          if (!draggedFilePath) {
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "move";
          clearDropIndicators();
          dirBtn.classList.add("drop-target");
        });

        dirWrapper.addEventListener("dragleave", (e) => {
          if (!dirWrapper.contains(e.relatedTarget)) {
            dirBtn.classList.remove("drop-target");
          }
        });

        dirWrapper.addEventListener("drop", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const srcPath = draggedFilePath || e.dataTransfer.getData("text/plain");
          clearDropIndicators();
          rootDropZoneEl.classList.add("hidden");
          if (!srcPath) {
            return;
          }
          const destPath = `${node.path}/${getFileName(srcPath)}`;
          moveFile(srcPath, destPath, node.path);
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
        row.draggable = true;

        row.addEventListener("dragstart", (e) => {
          draggedFilePath = node.path;
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", node.path);
          row.classList.add("dragging");
          if (node.path.includes("/")) {
            rootDropZoneEl.classList.remove("hidden");
          }
        });

        row.addEventListener("dragend", () => {
          draggedFilePath = null;
          row.classList.remove("dragging");
          rootDropZoneEl.classList.add("hidden");
          clearDropIndicators();
        });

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
        updateEditorHighlight();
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
      editorEl.scrollTop = 0;
      editorEl.scrollLeft = 0;
      updateEditorHighlight();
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

  function openNewFileForm() {
    newFileErrorEl.textContent = "";
    newFileErrorEl.classList.add("hidden");
    newFileInputEl.value = "";
    newFileFormEl.classList.remove("hidden");
    newFileInputEl.focus();
  }

  function closeNewFileForm() {
    newFileFormEl.classList.add("hidden");
    newFileInputEl.value = "";
    newFileErrorEl.textContent = "";
    newFileErrorEl.classList.add("hidden");
  }

  function expandAncestors(relPath) {
    const parts = relPath.split("/");
    let changed = false;
    let prefix = "";
    for (let i = 0; i < parts.length - 1; i++) {
      prefix = prefix ? `${prefix}/${parts[i]}` : parts[i];
      if (collapsedDirs.has(prefix)) {
        collapsedDirs.delete(prefix);
        changed = true;
      }
    }
    if (changed) {
      saveCollapsedDirs();
    }
  }

  async function createNewFile(rawPath) {
    const trimmed = rawPath.trim();
    if (!trimmed) {
      newFileErrorEl.textContent = "Enter a file name or relative path.";
      newFileErrorEl.classList.remove("hidden");
      newFileInputEl.focus();
      return;
    }

    newFileErrorEl.textContent = "";
    newFileErrorEl.classList.add("hidden");

    try {
      const res = await fetch("/api/file/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Failed to create file (HTTP ${res.status})`);
      }

      closeNewFileForm();
      expandAncestors(data.path);
      await loadFileTree();
      await openFile(data.path);
      editorEl.focus();
    } catch (err) {
      newFileErrorEl.textContent = err.message;
      newFileErrorEl.classList.remove("hidden");
      newFileInputEl.focus();
    }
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

  async function moveFile(sourcePath, destinationPath, targetDirPath = null) {
    if (!sourcePath || !destinationPath || sourcePath === destinationPath) {
      return;
    }

    showNotice("");
    try {
      if (activeFilePath === sourcePath && isDirty()) {
        await saveCurrentFile();
      }

      const res = await fetch("/api/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: sourcePath,
          destination: destinationPath,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Failed to move file (HTTP ${res.status})`);
      }

      if (targetDirPath && collapsedDirs.has(targetDirPath)) {
        collapsedDirs.delete(targetDirPath);
        saveCollapsedDirs();
      }

      if (activeFilePath === sourcePath) {
        activeFilePath = data.destination;
        activeFileEl.textContent = data.destination;
        updateEditorHighlight();
        updateDirtyState();
      }

      await loadFileTree();
    } catch (err) {
      showNotice(`Could not move "${sourcePath}": ${err.message}`);
    }
  }

  async function saveAndCompile() {
    if (isCompiling) {
      return;
    }

    const compiler = ALLOWED_COMPILERS.has(compilerSelectEl.value)
      ? compilerSelectEl.value
      : "pdflatex";

    isCompiling = true;
    compileBtn.disabled = true;
    compilerSelectEl.disabled = true;
    setStatus("compiling", "Compiling...");
    showNotice("");

    try {
      await saveCurrentFile();

      const res = await fetch("/api/compile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ compiler }),
      });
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
      compilerSelectEl.disabled = false;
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

  compilerSelectEl.addEventListener("change", () => {
    saveSelectedCompiler(compilerSelectEl.value);
  });

  newFileBtn.addEventListener("click", () => {
    if (newFileFormEl.classList.contains("hidden")) {
      openNewFileForm();
    } else {
      closeNewFileForm();
    }
  });

  cancelNewFileBtn.addEventListener("click", () => {
    closeNewFileForm();
  });

  newFileInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeNewFileForm();
    }
  });

  newFileFormEl.addEventListener("submit", (e) => {
    e.preventDefault();
    createNewFile(newFileInputEl.value);
  });

  refreshFilesBtn.addEventListener("click", () => {
    loadFileTree();
  });

  // Drop zones for moving nested files back to the project root
  rootDropZoneEl.addEventListener("dragover", (e) => {
    if (!draggedFilePath) {
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    clearDropIndicators();
    rootDropZoneEl.classList.add("drop-target");
  });

  rootDropZoneEl.addEventListener("dragleave", () => {
    rootDropZoneEl.classList.remove("drop-target");
  });

  rootDropZoneEl.addEventListener("drop", (e) => {
    e.preventDefault();
    const srcPath = draggedFilePath || e.dataTransfer.getData("text/plain");
    clearDropIndicators();
    rootDropZoneEl.classList.add("hidden");
    if (!srcPath) {
      return;
    }
    moveFile(srcPath, getFileName(srcPath));
  });

  fileTreeEl.addEventListener("dragover", (e) => {
    if (!draggedFilePath || !draggedFilePath.includes("/")) {
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    clearDropIndicators();
    fileTreeEl.classList.add("drop-target-root");
  });

  fileTreeEl.addEventListener("dragleave", (e) => {
    if (!fileTreeEl.contains(e.relatedTarget)) {
      fileTreeEl.classList.remove("drop-target-root");
    }
  });

  fileTreeEl.addEventListener("drop", (e) => {
    e.preventDefault();
    const srcPath = draggedFilePath || e.dataTransfer.getData("text/plain");
    clearDropIndicators();
    rootDropZoneEl.classList.add("hidden");
    if (!srcPath || !srcPath.includes("/")) {
      return;
    }
    moveFile(srcPath, getFileName(srcPath));
  });

  toggleLogBtn.addEventListener("click", () => {
    logPanelEl.classList.toggle("hidden");
  });

  closeLogBtn.addEventListener("click", () => {
    hideLog();
  });

  launcherBlankBtn.addEventListener("click", () => {
    initProjectFromLauncher("blank");
  });

  launcherSampleBtn.addEventListener("click", () => {
    initProjectFromLauncher("sample");
  });

  launcherOpenBtn.addEventListener("click", () => {
    initProjectFromLauncher("open");
  });

  // Global keyboard shortcuts: Ctrl+Enter (Save & Compile), Ctrl+S (Save only)
  document.addEventListener("keydown", (e) => {
    if (isLauncherVisible()) {
      return;
    }
    if (e.ctrlKey && e.key === "Enter") {
      e.preventDefault();
      saveAndCompile();
    } else if (e.ctrlKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      saveCurrentFile().catch((err) => showNotice(err.message));
    }
  });

  editorEl.addEventListener("input", () => {
    updateEditorHighlight();
    updateDirtyState();
  });

  editorEl.addEventListener("scroll", () => {
    syncEditorScroll();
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
      updateEditorHighlight();
      updateDirtyState();
    }
  });

  window.addEventListener("beforeunload", (e) => {
    if (isDirty()) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  bootstrap();
})();
