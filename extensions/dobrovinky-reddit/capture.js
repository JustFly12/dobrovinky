import { filterLinks, sendLinks } from "./upload.js";

const sendMenu = "dobrovinky-send-links";

function captureFeed(mode) {
  if (!/^https:\/\/(?:www\.)?reddit\.com$/.test(location.origin)
    || !/^\/r\/upliftingnews(?:\/new)?\/?$/i.test(location.pathname)) {
    return { error: "Open the r/UpliftingNews feed and click again." };
  }

  const cards = document.querySelectorAll("shreddit-feed shreddit-post");
  if (!cards.length) {
    return { error: "No feed cards found. Wait for Reddit to show the feed and click again." };
  }
  const links = Array.from(cards, card => card.getAttribute("content-href")).filter(Boolean);
  if (mode === "links") return { links };

  const snapshot = document.implementation.createHTMLDocument("Dobrovinky · r/UpliftingNews");
  const charset = snapshot.createElement("meta");
  charset.setAttribute("charset", "utf-8");
  snapshot.head.prepend(charset);
  const feed = snapshot.createElement("shreddit-feed");
  for (const href of links) {
    const post = snapshot.createElement("shreddit-post");
    post.setAttribute("content-href", href);
    const line = snapshot.createElement("p");
    line.textContent = href;
    post.append(line);
    feed.append(post);
  }
  snapshot.body.append(feed);
  return { html: `<!doctype html>\n${snapshot.documentElement.outerHTML}\n` };
}

async function setStatus(tabId, text, title) {
  await chrome.action.setBadgeText({ tabId, text });
  await chrome.action.setTitle({ tabId, title });
}

async function readTab(tab, mode) {
  if (!tab.url?.startsWith("https://")) throw new Error("Open the r/UpliftingNews feed and click again.");
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: captureFeed, args: [mode] });
  if (result.error) throw new Error(result.error);
  return result;
}

chrome.action.onClicked.addListener(async tab => {
  const tabId = tab.id;
  if (tabId === undefined) return;
  try {
    await setStatus(tabId, "…", "Dobrovinky · Capturing feed");
    const { html } = await readTab(tab, "html");
    const timestamp = new Date().toISOString().replaceAll(":", "-");
    await chrome.downloads.download({
      url: `data:text/html;charset=utf-8,${encodeURIComponent(html)}`,
      filename: `upliftingnews-${timestamp}.html`,
      conflictAction: "uniquify",
    });
    await setStatus(tabId, "OK", "Dobrovinky · HTML download started");
  } catch (error) {
    await setStatus(tabId, "!", error.message).catch(() => {});
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: sendMenu, title: "Send links to Dobrovinky", contexts: ["action"] });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== sendMenu || tab?.id === undefined) return;
  try {
    await setStatus(tab.id, "…", "Dobrovinky · Preparing publisher links");
    const { links } = await readTab(tab, "links");
    const filtered = filterLinks(links);
    if (filtered.length === 0) {
      await setStatus(tab.id, "0", "Dobrovinky · No publisher links to send");
      return;
    }
    const { uploadToken } = await chrome.storage.session.get("uploadToken");
    const result = await sendLinks(filtered, uploadToken);
    await setStatus(tab.id, `${result.queued}`, `Dobrovinky · ${result.queued} queued, ${result.duplicates} already in the inbox`);
  } catch (error) {
    await setStatus(tab.id, "!", error.message).catch(() => {});
  }
});
