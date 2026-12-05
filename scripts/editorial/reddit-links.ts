import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { savedRedditPublisherLinks } from "../../lib/ingestion/saved-reddit";
import { saveRedditListing } from "./reddit-capture";
import { stageRedditLinks } from "./reddit-link-outbox";

async function downloadListing(destination: string) {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({ channel: "chrome", headless: false });
  try {
    return await saveRedditListing(await browser.newPage(), destination);
  } finally {
    await browser.close();
  }
}

async function main() {
  const { values: { download, outbox }, positionals } = parseArgs({
    options: { download: { type: "string" }, outbox: { type: "string" } },
    allowPositionals: true,
  });
  const [page] = positionals;
  if (download === "" || outbox === "" || positionals.length > 1 || (download && page)
    || (!download && !page && !outbox)) {
    throw new Error("Usage: node --import tsx scripts/editorial/reddit-links.ts <saved-page.html> [--outbox DIRECTORY]\n"
      + "Or use --download NEW_PAGE.html [--outbox DIRECTORY] to capture the listing in Chrome.\n"
      + "Run with --outbox DIRECTORY alone to finish writing pending batches.");
  }

  const html = download ? await downloadListing(download) : page ? await readFile(page, "utf8") : "";
  const links = savedRedditPublisherLinks(html);
  const output = outbox ? stageRedditLinks(outbox, links) : links;
  console.log(JSON.stringify(output, null, 2));
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
