function captureFeed() {
  if (!/^https:\/\/(?:www\.)?reddit\.com$/.test(location.origin)
    || !/^\/r\/upliftingnews(?:\/new)?\/?$/i.test(location.pathname)) {
    return { error: "Open the r/UpliftingNews feed and click again." };
  }

  const cards = document.querySelectorAll("shreddit-feed shreddit-post");
  if (!cards.length) {
    return { error: "No feed cards found. Wait for Reddit to show the feed and click again." };
  }

  const snapshot = document.implementation.createHTMLDocument("Dobrovinky · r/UpliftingNews");
  const charset = snapshot.createElement("meta");
  charset.setAttribute("charset", "utf-8");
  snapshot.head.prepend(charset);
  const feed = snapshot.createElement("shreddit-feed");
  for (const card of cards) {
    const href = card.getAttribute("content-href");
    if (!href) continue;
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

chrome.action.onClicked.addListener(async tab => {
  const tabId = tab.id;
  if (tabId === undefined) return;
  try {
    await setStatus(tabId, "…", "Dobrovinky · Capturing feed");
    if (!tab.url?.startsWith("https://")) {
      await setStatus(tabId, "!", "Open the r/UpliftingNews feed and click again.");
      return;
    }
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: captureFeed });
    if (result.error) {
      await setStatus(tabId, "!", result.error);
      return;
    }
    const timestamp = new Date().toISOString().replaceAll(":", "-");
    await chrome.downloads.download({
      url: `data:text/html;charset=utf-8,${encodeURIComponent(result.html)}`,
      filename: `upliftingnews-${timestamp}.html`,
      conflictAction: "uniquify",
    });
    await setStatus(tabId, "OK", "Dobrovinky · HTML download started");
  } catch (error) {
    console.warn("Dobrovinky capture failed", error);
    await setStatus(tabId, "!", "Could not save this tab. Open the feed and try again.").catch(() => {});
  }
});
