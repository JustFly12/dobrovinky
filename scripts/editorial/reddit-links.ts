import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { savedRedditPublisherLinks } from "../../lib/ingestion/saved-reddit";
import { stageRedditLinks } from "./reddit-link-outbox";

async function main() {
  const { values, positionals } = parseArgs({ options: { outbox: { type: "string" } }, allowPositionals: true });
  if (positionals.length > 1 || values.outbox === "" || (!values.outbox && positionals.length !== 1)) {
    throw new Error("Usage: node --import tsx scripts/editorial/reddit-links.ts <saved-page.html> [--outbox DIRECTORY]\n"
      + "Run with --outbox DIRECTORY alone to finish writing pending batches.");
  }

  const [page] = positionals;
  const links = page ? savedRedditPublisherLinks(await readFile(page, "utf8")) : [];
  const output = values.outbox ? stageRedditLinks(values.outbox, links) : links;
  console.log(JSON.stringify(output, null, 2));
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
