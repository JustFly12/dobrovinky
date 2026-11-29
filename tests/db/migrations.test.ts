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
      expect(await migrator.migrate()).toEqual({ from: 0, to: 2, applied: [1, 2] });
      expect(await migrator.migrate()).toEqual({ from: 2, to: 2, applied: [] });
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
      expect(await migrator.migrate()).toEqual({ from: 1, to: 2, applied: [2] });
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
});
