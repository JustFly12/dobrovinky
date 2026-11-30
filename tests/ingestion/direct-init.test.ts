import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { allTopics } from "../../app/categories";
import { pilots } from "../../lib/ingestion/sources";

it("initializes a private direct-feed database once and preserves existing operator settings on retry", () => {
  const directory = mkdtempSync(join(tmpdir(), "dobrovinky-init-"));
  const file = join(directory, "news.sqlite");
  const run = () => spawnSync(process.execPath, ["--import", "tsx", "scripts/db/init-direct-news.ts", "--file", file], { encoding: "utf8" });
  try {
    expect(run().status).toBe(0);
    expect(statSync(file).mode & 0o077).toBe(0);
    const db = new DatabaseSync(file);
    try {
      expect(db.prepare("SELECT id FROM source WHERE enabled=1 ORDER BY id").all().map(row => row.id))
        .toEqual(pilots.map(p => p.source.id).sort());
      expect(db.prepare("SELECT COUNT(*) AS n FROM publisher WHERE enabled=1").get()?.n).toBe(pilots.length);
      expect(db.prepare("SELECT COUNT(*) AS n FROM category WHERE active=1").get()?.n).toBe(allTopics.length);
      expect(db.prepare("SELECT COUNT(*) AS n FROM category WHERE parent_id='priroda'").get()?.n).toBe(2);
      db.prepare("UPDATE source SET enabled=0 WHERE id='mit-news'").run();
    } finally { db.close(); }
    expect(run().status).toBe(1);
    const after = new DatabaseSync(file, { readOnly: true });
    try { expect(after.prepare("SELECT enabled FROM source WHERE id='mit-news'").get()?.enabled).toBe(0); }
    finally { after.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
