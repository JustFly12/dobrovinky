const endpoint = "https://91.107.230.6/dobrovinky/api/intake/reddit-links";
const internalDomain = /(?:^|\.)(?:reddit\.com|redd\.it|redditmedia\.com|redditstatic\.com|localhost|local|internal|onion|invalid|test)$/;
const hostnamePattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const credentialParam = /^(?:access_token|authorization|token|sig(?:nature)?|x-amz-.*|x-goog-.*|api[_-]?key)$/i;
const batchSize = 200;

export function filterLinks(values) {
  const links = new Set();
  for (const raw of values) {
    const value = raw.trim();
    if (value.length > 2048 || !value.startsWith("https://") || /[\u0000-\u0020\u007f\\]/.test(value)) continue;
    let url;
    try { url = new URL(value); } catch { continue; }
    if (url.username || url.password || url.port || url.hostname.length > 253 || !hostnamePattern.test(url.hostname)
      || internalDomain.test(url.hostname) || /%(?:00|0a|0d|2f|5c|25)/i.test(url.pathname)
      || /%(?![0-9a-f]{2})/i.test(url.pathname + url.search)
      || [...url.searchParams.keys()].some(key => credentialParam.test(key))) continue;
    url.hash = "";
    if (url.href.length <= 2048) links.add(url.href);
  }
  return [...links];
}

export async function sendLinks(links, token, request = (url, options) => fetch(url, options)) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Set your upload token in the extension options first.");
  const result = { queued: 0, duplicates: 0 };
  for (let offset = 0; offset < links.length; offset += batchSize) {
    const batch = links.slice(offset, offset + batchSize);
    const response = await request(endpoint, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(batch),
    });
    if (response.status === 401) throw new Error("Hetzner rejected the upload token.");
    if (response.status === 429) throw new Error("Hetzner temporarily limited uploads. Try again later.");
    if (response.status !== 202) throw new Error(`Hetzner did not accept the batch (HTTP ${response.status}).`);
    const receipt = await response.json();
    if (!Number.isInteger(receipt?.links) || receipt.links < 0 || receipt.links > batch.length
      || typeof receipt.duplicate !== "boolean") throw new Error("Hetzner returned an invalid receipt.");
    if (receipt.duplicate) result.duplicates += receipt.links;
    else result.queued += receipt.links;
  }
  return result;
}
