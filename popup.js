const STORAGE_KEY = "autoCopyEnabled";
const HISTORY_KEY = "copyHistory";
const HISTORY_LIMIT = 20;

const toggle = document.getElementById("toggle");
const statusText = document.getElementById("statusText");
const closeButton = document.querySelector(".closeButton");
const superCopyButton = document.getElementById("superCopyButton");
const copyPageButton = document.getElementById("copyPageButton");
const clearHistoryButton = document.getElementById("clearHistoryButton");
const historyList = document.getElementById("historyList");
const emptyState = document.getElementById("emptyState");

chrome.storage.sync.get({ [STORAGE_KEY]: true }, (result) => {
  setEnabled(result[STORAGE_KEY] !== false, false);
});

renderHistory();

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[HISTORY_KEY]) renderHistory();
});

toggle.addEventListener("change", () => {
  setEnabled(toggle.checked, true);
});

closeButton.addEventListener("click", () => {
  window.close();
});

superCopyButton.addEventListener("click", async () => {
  if (!toggle.checked) return;

  const pageInfo = await getCurrentPageInfo();
  const titleAndUrl = formatTitleAndUrl(pageInfo.title, pageInfo.url);
  const text = pageInfo.selection ? `${titleAndUrl}\n\n${pageInfo.selection}` : titleAndUrl;

  await copyAndRecord(text, pageInfo, "完整引用");
});

copyPageButton.addEventListener("click", async () => {
  if (!toggle.checked) return;

  const pageInfo = await getCurrentPageInfo();
  await copyAndRecord(formatTitleAndUrl(pageInfo.title, pageInfo.url), pageInfo, "标题URL");
});

clearHistoryButton.addEventListener("click", () => {
  chrome.storage.local.set({ [HISTORY_KEY]: [] }, renderHistory);
});

function setEnabled(enabled, shouldPersist) {
  toggle.checked = enabled;
  statusText.textContent = enabled
    ? "已开启 · 当前网页可用"
    : "已关闭，选中文字不会自动复制";
  superCopyButton.disabled = !enabled;
  copyPageButton.disabled = !enabled;

  if (!shouldPersist) return;

  chrome.storage.sync.set({ [STORAGE_KEY]: enabled }, () => {
    notifyActiveTab(enabled);
  });
}

function notifyActiveTab(enabled) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (!tab || !tab.id) return;

    chrome.tabs.sendMessage(tab.id, {
      type: "AUTO_COPY_SET_ENABLED",
      enabled
    }, () => {
      chrome.runtime.lastError;
    });
  });
}

async function getCurrentPageInfo() {
  const tab = await getActiveTab();
  const fallback = {
    title: tab && tab.title ? tab.title : "未命名网页",
    url: tab && tab.url ? tab.url : "",
    selection: ""
  };

  if (!tab || !tab.id) return fallback;

  const response = await new Promise((resolve) => {
    chrome.tabs.sendMessage(tab.id, {
      type: "AUTO_COPY_GET_PAGE_INFO"
    }, (message) => {
      if (chrome.runtime.lastError) {
        resolve(null);
        return;
      }

      resolve(message || null);
    });
  });

  try {
    return {
      title: response && response.title ? response.title : fallback.title,
      url: response && response.url ? response.url : fallback.url,
      selection: response && response.selection ? response.selection.trim() : ""
    };
  } catch (error) {
    return fallback;
  }
}

function getActiveTab() {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      resolve(tabs[0] || null);
    });
  });
}

function formatTitleAndUrl(title, url) {
  return `${title || "未命名网页"}\n${url || ""}`.trim();
}

async function copyAndRecord(text, pageInfo, source) {
  const normalizedText = text.trim();
  if (!normalizedText) return;

  await chrome.runtime.sendMessage({
    type: "COPY_TEXT",
    text: normalizedText,
    title: pageInfo.title || "未命名网页",
    url: pageInfo.url || "",
    source
  });
}

function renderHistory() {
  chrome.storage.local.get({ [HISTORY_KEY]: [] }, (result) => {
    const items = Array.isArray(result[HISTORY_KEY]) ? result[HISTORY_KEY] : [];
    historyList.textContent = "";
    emptyState.style.display = items.length ? "none" : "block";

    for (const item of items.slice(0, HISTORY_LIMIT)) {
      const listItem = document.createElement("li");
      const article = document.createElement("article");
      const body = document.createElement("div");
      const text = document.createElement("span");
      const hint = document.createElement("span");
      const meta = document.createElement("span");
      const title = document.createElement("span");
      const time = document.createElement("span");
      const copyButton = document.createElement("button");

      article.className = "historyItem";
      body.className = "historyBody";
      text.className = "historyText";
      hint.className = "historyHint";
      meta.className = "historyMeta";
      title.className = "historyTitle";
      time.className = "historyTime";
      copyButton.className = "copyHistoryButton";
      copyButton.type = "button";

      text.textContent = item.text;
      hint.textContent = "点击右侧按钮可再次复制";
      title.textContent = item.source ? `${item.source} · ${item.title || "未命名网页"}` : item.title || "未命名网页";
      time.textContent = formatTime(item.createdAt);
      copyButton.textContent = "复制";
      copyButton.title = "再次复制";

      meta.append(title, time);
      body.append(text, hint, meta);
      copyButton.addEventListener("click", async () => {
        await copyAndRecord(item.text, item, "历史重用");
      });

      article.append(body, copyButton);
      listItem.appendChild(article);
      historyList.appendChild(listItem);
    }
  });
}

function formatTime(timestamp) {
  if (!timestamp) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(timestamp));
}
