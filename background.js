const HISTORY_KEY = "copyHistory";
const HISTORY_LIMIT = 20;
let creatingOffscreenDocument = null;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== "COPY_TEXT") return;

  copyText(message)
    .then(() => {
      sendResponse({ ok: true });
    })
    .catch((error) => {
      sendResponse({
        ok: false,
        error: error && error.message ? error.message : String(error)
      });
    });

  return true;
});

async function copyText(message) {
  const text = String(message.text || "").trim();
  if (!text) throw new Error("No text to copy");

  await ensureOffscreenDocument();

  const response = await chrome.runtime.sendMessage({
    type: "OFFSCREEN_COPY_TEXT",
    text
  });

  if (!response || !response.ok) {
    throw new Error(response && response.error ? response.error : "Offscreen copy failed");
  }

  await saveHistory({
    text,
    title: message.title || "未命名网页",
    url: message.url || "",
    source: message.source || "复制"
  });
}

async function ensureOffscreenDocument() {
  const offscreenUrl = chrome.runtime.getURL("offscreen.html");

  if (chrome.runtime.getContexts) {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [offscreenUrl]
    });

    if (contexts.length > 0) return;
  }

  if (creatingOffscreenDocument) {
    await creatingOffscreenDocument;
    return;
  }

  creatingOffscreenDocument = chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: ["CLIPBOARD"],
    justification: "Copy selected webpage text to the clipboard."
  });

  try {
    await creatingOffscreenDocument;
  } catch (error) {
    const message = error && error.message ? error.message : "";
    if (!message.includes("Only a single offscreen document")) throw error;
  } finally {
    creatingOffscreenDocument = null;
  }
}

function saveHistory(entry) {
  return new Promise((resolve) => {
    chrome.storage.local.get({ [HISTORY_KEY]: [] }, (result) => {
      const existingItems = Array.isArray(result[HISTORY_KEY]) ? result[HISTORY_KEY] : [];
      const normalizedText = entry.text.trim();
      const withoutDuplicate = existingItems.filter((item) => item.text !== normalizedText);
      const nextItems = [
        {
          id: String(Date.now()),
          text: normalizedText,
          title: entry.title,
          url: entry.url,
          source: entry.source,
          createdAt: Date.now()
        },
        ...withoutDuplicate
      ].slice(0, HISTORY_LIMIT);

      chrome.storage.local.set({ [HISTORY_KEY]: nextItems }, resolve);
    });
  });
}
