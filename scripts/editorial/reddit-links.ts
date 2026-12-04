import { readFile } from "node:fs/promises";
import { savedRedditPublisherLinks } from "../../lib/ingestion/saved-reddit";

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1) throw new Error("Usage: node --import tsx scripts/editorial/reddit-links.ts <saved-page.html>");

  const html = await readFile(args[0], "utf8");
  console.log(JSON.stringify(savedRedditPublisherLinks(html), null, 2));
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
