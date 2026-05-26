(function () {
  const STORAGE_KEY = "autoCopyEnabled";
  const TOAST_ID = "__auto_copy_selection_toast__";
  const TOAST_DURATION_MS = 1500;
  const COPY_DELAY_MS = 80;
  const BLOCKED_EVENT_TYPES = [
    "copy",
    "cut",
    "contextmenu",
    "selectstart",
    "mousedown",
    "mouseup",
    "touchend",
    "keydown",
    "keyup",
    "paste"
  ];

  let enabled = true;
  let lastCopiedText = "";
  let selectionSnapshot = "";
  let selectionSnapshotAt = 0;
  let copyTimer = 0;
  let toastTimer = 0;

  init();

  function init() {
    installUnlockStyles();
    installEventUnlockers();

    chrome.storage.sync.get({ [STORAGE_KEY]: true }, (result) => {
      enabled = result[STORAGE_KEY] !== false;
      setUnlockStylesEnabled(enabled);
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "sync" || !changes[STORAGE_KEY]) return;
      enabled = changes[STORAGE_KEY].newValue !== false;
      setUnlockStylesEnabled(enabled);
    });

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (!message) return;

      if (message.type === "AUTO_COPY_SET_ENABLED") {
        enabled = message.enabled !== false;
        setUnlockStylesEnabled(enabled);
        return;
      }

      if (message.type === "AUTO_COPY_GET_PAGE_INFO") {
        sendResponse({
          title: document.title || "",
          url: location.href,
          selection: getCopyCandidate()
        });
      }
    });

    document.addEventListener("selectionchange", updateSelectionSnapshot, true);
  }

  function installUnlockStyles() {
    const style = document.createElement("style");
    style.id = "__auto_copy_selection_unlock_styles__";
    style.textContent = `
      html.__auto_copy_selection_enabled__,
      html.__auto_copy_selection_enabled__ *,
      html.__auto_copy_selection_enabled__ *::before,
      html.__auto_copy_selection_enabled__ *::after {
        -webkit-user-select: text !important;
        user-select: text !important;
      }
    `;

    const appendStyle = () => {
      const root = document.documentElement || document.head;
      if (root && !document.getElementById(style.id)) root.appendChild(style);
      setUnlockStylesEnabled(enabled);
    };

    if (document.documentElement) {
      appendStyle();
    } else {
      document.addEventListener("DOMContentLoaded", appendStyle, { once: true });
    }
  }

  function setUnlockStylesEnabled(isEnabled) {
    const root = document.documentElement;
    if (!root) return;
    root.classList.toggle("__auto_copy_selection_enabled__", isEnabled);
  }

  function installEventUnlockers() {
    const unlockEvent = (event) => {
      if (!enabled) return;

      if (event.type === "mouseup" || event.type === "touchend" || event.type === "keyup") {
        scheduleCopySelection();
      }

      if (event.type === "keydown" && !isCopyRelatedShortcut(event)) return;

      event.stopImmediatePropagation();
    };

    for (const type of BLOCKED_EVENT_TYPES) {
      window.addEventListener(type, unlockEvent, true);
      document.addEventListener(type, unlockEvent, true);
    }
  }

  function scheduleCopySelection() {
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(copySelection, COPY_DELAY_MS);
  }

  async function copySelection() {
    if (!enabled) return;

    updateSelectionSnapshot();
    const selectedText = getCopyCandidate();
    if (!selectedText || selectedText === lastCopiedText) return;

    let response = null;
    try {
      response = await chrome.runtime.sendMessage({
        type: "COPY_TEXT",
        text: selectedText,
        title: document.title || "未命名网页",
        url: location.href,
        source: "自动复制"
      });
    } catch (error) {
      return;
    }

    if (!response || !response.ok) return;

    lastCopiedText = selectedText;
    showToast(selectedText);
  }

  function updateSelectionSnapshot() {
    const selectedText = getSelectedText();
    if (!selectedText) return;

    selectionSnapshot = selectedText;
    selectionSnapshotAt = Date.now();
  }

  function getCopyCandidate() {
    const selectedText = getSelectedText();
    if (selectedText) return selectedText;

    const snapshotIsRecent = Date.now() - selectionSnapshotAt < 1500;
    return snapshotIsRecent ? selectionSnapshot : "";
  }

  function isCopyRelatedShortcut(event) {
    const key = String(event.key || "").toLowerCase();
    return (event.ctrlKey || event.metaKey) && ["a", "c", "v", "x"].includes(key);
  }

  function getSelectedText() {
    const activeElement = document.activeElement;

    if (isTextInput(activeElement)) {
      const start = activeElement.selectionStart;
      const end = activeElement.selectionEnd;
      if (typeof start === "number" && typeof end === "number" && end > start) {
        return activeElement.value.slice(start, end).trim();
      }
    }

    const selection = window.getSelection();
    return selection ? selection.toString().trim() : "";
  }

  function isTextInput(element) {
    if (!element) return false;

    const tagName = element.tagName;
    if (tagName === "TEXTAREA") return true;
    if (tagName !== "INPUT") return false;

    const textTypes = new Set([
      "email",
      "number",
      "password",
      "search",
      "tel",
      "text",
      "url"
    ]);

    return textTypes.has((element.type || "text").toLowerCase());
  }

  function showToast(text) {
    let toast = document.getElementById(TOAST_ID);

    if (!toast) {
      toast = document.createElement("div");
      toast.id = TOAST_ID;
      toast.setAttribute("role", "status");
      toast.style.position = "fixed";
      toast.style.right = "20px";
      toast.style.bottom = "20px";
      toast.style.zIndex = "2147483647";
      toast.style.padding = "10px 14px";
      toast.style.borderRadius = "8px";
      toast.style.background = "linear-gradient(90deg, #7c3cff 0%, #6538f2 52%, #20c6ec 100%)";
      toast.style.color = "#ffffff";
      toast.style.font = "500 14px/1.2 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      toast.style.boxShadow = "0 10px 26px rgba(101, 56, 242, 0.24)";
      toast.style.pointerEvents = "none";
      toast.style.maxWidth = "260px";
      toast.style.whiteSpace = "normal";
      toast.style.opacity = "0";
      toast.style.transform = "translateY(8px)";
      toast.style.transition = "opacity 140ms ease, transform 140ms ease";
      document.documentElement.appendChild(toast);
    }

    const preview = text.replace(/\s+/g, " ").trim().slice(0, 36);
    toast.textContent = `已复制 ${text.length} 字：${preview}${text.length > 36 ? "..." : ""}`;

    window.clearTimeout(toastTimer);
    requestAnimationFrame(() => {
      toast.style.opacity = "1";
      toast.style.transform = "translateY(0)";
    });

    toastTimer = window.setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transform = "translateY(8px)";
    }, TOAST_DURATION_MS);
  }
})();
