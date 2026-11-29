import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createWriter } from "../../lib/db/writer";
import { isJokeAdapter, type JokeAdapter } from "./adapters";
import { importCachedJokePage, seedJokeSources } from "./collection";

interface ManifestEntry {
  adapter: JokeAdapter;
  url: string;
  file: string;
  listingUrl?: string;
}

function parseManifest(value: unknown): ManifestEntry[] {
  if (!Array.isArray(value) || value.length > 500) throw new Error("Invalid cached joke manifest");
  return value.map(page => {
    if (!page || typeof page.adapter !== "string" || !isJokeAdapter(page.adapter) ||
        typeof page.url !== "string" || typeof page.file !== "string" ||
        (page.listingUrl !== undefined && typeof page.listingUrl !== "string")) throw new Error("Invalid cached joke manifest");
    return { adapter: page.adapter, url: page.url, file: page.file, listingUrl: page.listingUrl };
  });
}

async function boundedFile(filename: string, max: number) {
  const info = await stat(filename);
  if (!info.isFile() || info.size > max) throw new Error("Invalid cached joke file");
  const bytes = await readFile(filename);
  if (bytes.length > max) throw new Error("Invalid cached joke file");
  return bytes;
}

export async function runJokeCli(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true,
    options: { file: { type: "string" }, manifest: { type: "string" } } });
  const [command, extra] = positionals;
  if (extra || (command !== "jokes-seed" && command !== "jokes-import") ||
      (command === "jokes-import") !== Boolean(values.manifest)) throw new Error("Unknown worker command");
  const filename = values.file ?? (process.env.DOBROVINKY_LOCAL_DB || ".local/db/dobrovinky.sqlite");
  const writer = createWriter({ kind: "local", filename });
  try {
    if (command === "jokes-seed") {
      await seedJokeSources(writer);
      console.log(JSON.stringify({ status: "seeded" }));
      return;
    }
    const manifest = parseManifest(JSON.parse((await boundedFile(values.manifest!, 512_000)).toString("utf8")));
    const fence = await writer.claim({ job: "jokes-cache-import", owner: randomUUID(), dueAt: Date.now(), ttlMs: 120_000 });
    if (!fence) throw new Error("Joke import already active");
    const counts: Partial<Record<JokeAdapter, { observed: number; fits: number; results: Record<string, number>; fitReasons: Record<string, number> }>> = {};
    let imported = 0;
    try {
      for (const page of manifest) {
        const results = await importCachedJokePage(writer, fence, { ...page, body: await boundedFile(page.file, 4_000_000) });
        const stats = counts[page.adapter] ??= { observed: 0, fits: 0, results: {}, fitReasons: {} };
        for (const result of results) {
          stats.observed++;
          if (result.fitReason === "fits") stats.fits++;
          stats.results[result.disposition] = (stats.results[result.disposition] ?? 0) + 1;
          stats.fitReasons[result.fitReason] = (stats.fitReasons[result.fitReason] ?? 0) + 1;
        }
        imported += results.length;
      }
    } catch (error) {
      await writer.finishClaim(fence, "failure", imported, "cached-joke-import-failed").catch(() => undefined);
      throw error;
    }
    await writer.finishClaim(fence, "success", imported);
    console.log(JSON.stringify({ pages: manifest.length, observed: imported, sources: counts }));
  } finally {
    writer.close();
  }
}
