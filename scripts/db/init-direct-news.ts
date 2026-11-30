import { link, mkdir, mkdtemp, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { categories } from "../../app/categories";
import { createMigrator } from "../../lib/db/migrator";
import { createWriter } from "../../lib/db/writer";
import { pilots } from "../../lib/ingestion/sources";
import { seedSources } from "../../worker/ingestion/cycle";

async function initialize() {
  const { values } = parseArgs({ options: { file: { type: "string" } } });
  if (!values.file) throw new Error("Specify --file with a new local database path.");
  const destination = resolve(values.file);
  const parent = dirname(destination);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const staging = await mkdtemp(join(parent, ".direct-news-"));
  try {
    const target = { kind: "local" as const, filename: join(staging, "news.sqlite") };
    const migrator = createMigrator(target);
    try { await migrator.migrate(); } finally { migrator.close(); }
    const writer = createWriter(target);
    try {
      await seedSources(writer);
      for (const { publisher, source } of pilots) {
        await writer.putPublisher({ ...publisher, revision: publisher.revision + 1, enabled: true });
        await writer.putSource({ ...source, revision: source.revision + 1, enabled: true });
      }
      const fence = await writer.claim({ job: "init-direct-news", owner: "local-operator", dueAt: Date.now(), ttlMs: 60_000 });
      if (!fence) throw new Error("Unable to initialize the news categories.");
      for (const category of categories) {
        await writer.putCategory(fence, { id: category.id, slug: category.id, label: category.label, active: true });
        for (const child of category.children ?? []) {
          await writer.putCategory(fence, { id: child.id, slug: child.id, label: child.label, active: true, parentId: category.id });
        }
      }
      await writer.finishClaim(fence, "success", 0);
    } finally { writer.close(); }
    // Publish the closed SQLite file atomically, retaining any existing destination.
    await link(target.filename, destination);
    console.log(JSON.stringify({ file: destination, feeds: pilots.map(p => p.source.id), redditEnabled: false }));
  } finally { await rm(staging, { recursive: true, force: true }); }
}

process.umask(0o077);
void initialize().catch(error => {
  console.error(error?.code === "EEXIST" ? "The destination already exists. Choose a new database path." : String(error?.message ?? error));
  process.exitCode = 1;
});
