import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";

const dirs: string[] = [];
function tempDatabase() {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-db-"));
  dirs.push(dir);
  return join(dir, "test.sqlite");
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("database migrations", () => {
  it("initializes a fresh file once and synchronizes private and public incarnation", async () => {
    const { createMigrator } = await import("../../lib/db/migrator");
    const filename = tempDatabase();
    const migrator = createMigrator({ kind: "local", filename });
    try {
      expect(await migrator.migrate()).toEqual({ from: 0, to: 12, applied: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] });
      expect(await migrator.migrate()).toEqual({ from: 12, to: 12, applied: [] });
    } finally {
      migrator.close();
    }
    const db = new DatabaseSync(filename);
    try {
      const state = db.prepare("SELECT incarnation FROM public_state").get();
      expect(state?.incarnation).toMatch(/^[0-9a-f]{32}$/);
      expect(state).toEqual(db.prepare("SELECT incarnation FROM site_state").get());
      expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally {
      db.close();
    }
  });

  it("rolls forward from v1 without losing rows and rejects a changed migration checksum", async () => {
    const { createMigrator } = await import("../../lib/db/migrator");
    const filename = tempDatabase();
    const migrator = createMigrator({ kind: "local", filename });
    try {
      expect(await migrator.migrate(1)).toEqual({ from: 0, to: 1, applied: [1] });
      const db = new DatabaseSync(filename);
      try {
        db.exec("INSERT INTO publisher (id,domain,name,language) VALUES ('p','example.com','Public name','cs')");
      } finally {
        db.close();
      }
      expect(await migrator.migrate()).toEqual({ from: 1, to: 12, applied: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] });
      const upgraded = new DatabaseSync(filename);
      try {
        expect(upgraded.prepare("SELECT name FROM publisher").get()?.name).toBe("Public name");
        upgraded.exec("UPDATE schema_migration SET checksum=printf('%064d',0) WHERE version=1");
      } finally {
        upgraded.close();
      }
      await expect(migrator.migrate()).rejects.toThrow(/checksum/);
    } finally {
      migrator.close();
    }
  });

  it("retains v2 projection records without exposing an unverified legacy URL or old visibility identity", async () => {
    const { createMigrator } = await import("../../lib/db/migrator");
    const { createReader } = await import("../../lib/db/reader");
    const target = { kind: "local" as const, filename: tempDatabase() };
    const migrator = createMigrator(target, () => 2000);
    try {
      await migrator.migrate(2);
      const old = new DatabaseSync(target.filename);
      let oldIncarnation;
      try {
        oldIncarnation = old.prepare("SELECT incarnation FROM public_state").get()?.incarnation;
        old.exec("INSERT INTO public_category VALUES ('category','category','Category',NULL)");
        old.prepare("INSERT INTO public_article VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(
          "legacy", "legacy", "category", 1, 1000, "Legacy title", "Legacy preview", JSON.stringify({
            renditions: [{ url: "https://legacy.example.org/image.webp?fixture_signature=synthetic" }],
          }), "{}", "{}", null, null,
        );
        old.exec("UPDATE public_state SET last_release_seq=1; UPDATE site_state SET last_release_seq=1");
      } finally { old.close(); }
      expect(await migrator.migrate()).toEqual({ from: 2, to: 12, applied: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12] });
      const reader = createReader(target);
      const db = new DatabaseSync(target.filename, { readOnly: true });
      try {
        expect((await reader.getState()).incarnation).not.toBe(oldIncarnation);
        expect(await reader.getArticle("legacy")).toBeNull();
        expect((await reader.scanCards({ limit: 10 })).cards).toEqual([]);
        expect(db.prepare("SELECT slug,headline,image,delivery_verified FROM public_article").get()).toMatchObject({
          slug: "legacy", headline: "Legacy title", image: '{"renditions":[]}', delivery_verified: 0,
        });
      } finally { reader.close(); db.close(); }
    } finally { migrator.close(); }
  });

});

it("backfills an empty v7 feature snapshot and reconstructs its public marker on restore", async () => {
  const { createMigrator } = await import("../../lib/db/migrator");
  const { createReader } = await import("../../lib/db/reader");
  const { createWriter } = await import("../../lib/db/writer");
  const hour = Date.UTC(2026, 10, 29, 12);
  const clock = () => hour + 3_600_001;
  const target = { kind: "local" as const, filename: tempDatabase() };
  const migrator = createMigrator(target, clock);
  await migrator.migrate(7);
  const sql = new DatabaseSync(target.filename);
  try {
    sql.prepare("INSERT INTO featured_snapshot VALUES (?)").run(hour);
    expect(await migrator.migrate()).toEqual({ from: 7, to: 12, applied: [8, 9, 10, 11, 12] });
    const reader = createReader(target, { cursorKey: Buffer.alloc(32, 29), clock });
    const writer = createWriter(target, { clock });
    try {
      expect(await reader.readFeed()).toMatchObject({ featureHour: hour, featured: [] });
      sql.exec("DELETE FROM public_feature_snapshot");
      const fence = (await writer.claim({ job: "restore", owner: "fixture", dueAt: clock(), ttlMs: 1000 }))!;
      const prior = await reader.getState();
      expect(await writer.beginRestoredIncarnation(fence)).toMatchObject({ revision: prior.revision, visibilityEpoch: prior.visibilityEpoch });
      expect(await reader.readFeed()).toMatchObject({ featureHour: hour, featured: [] });
    } finally { reader.close(); writer.close(); }
  } finally { sql.close(); migrator.close(); }
});

it("retains retired Reddit RSS items and publisher dates when adding a separate link share time", async () => {
  const { createMigrator } = await import("../../lib/db/migrator");
  const target = { kind: "local" as const, filename: tempDatabase() };
  const migrator = createMigrator(target);
  await migrator.migrate(8);
  const sql = new DatabaseSync(target.filename);
  try {
    sql.exec(`INSERT INTO publisher (id,domain,name,language) VALUES ('p','example.com','Publisher','en');
      INSERT INTO source (id,kind,adapter_key,adapter_version,url,language,attribution)
        VALUES ('reddit-r-upliftingnews','link','unavailable','unavailable/1','https://www.reddit.com/r/UpliftingNews/.rss','en','r/UpliftingNews');
      INSERT INTO story_cluster (id,canonical_url,fingerprint,headline_tokens,observed_at)
        VALUES ('cluster','https://example.com/story',printf('%064d',0),'legacy',1000);
      INSERT INTO source_item (id,source_id,publisher_id,canonical_url,external_id,headline,language,published_at,observed_at,
        content_digest,stage_digest,cluster_id)
        VALUES ('legacy','reddit-r-upliftingnews','p','https://example.com/story','legacy-id','Legacy story','en',999,1000,
          printf('%064d',0),printf('%064d',0),'cluster')`);
    expect(await migrator.migrate()).toEqual({ from: 8, to: 12, applied: [9, 10, 11, 12] });
    expect(sql.prepare(`SELECT canonical_url,external_id,published_at,discovery_published_at,s.enabled FROM source_item i
      JOIN source s ON s.id=i.source_id WHERE i.id='legacy'`).get()).toMatchObject({ canonical_url: "https://example.com/story",
      external_id: "legacy-id", published_at: 999, discovery_published_at: null, enabled: 0 });
  } finally { sql.close(); migrator.close(); }
});
