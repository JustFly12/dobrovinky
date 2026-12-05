import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { connect } from "./connection";
import { migrateJokeSequences, quarantineOldJokeExtractions } from "./jokes";
import { backfillPublishedMediaGrants } from "./published-media";
import { emitChange, first } from "./store";
import type { DatabaseTarget } from "./types";

const filenames = [
  "0001_discovery.sql",
  "0002_publication.sql",
  "0003_publication_evidence.sql",
  "0004_ingestion_evidence.sql",
  "0005_joke_sequence.sql",
  "0006_joke_corrections.sql",
  "0007_joke_extraction_proof.sql",
  "0008_publication_schedule.sql",
  "0009_discovery_published_at.sql",
  "0010_editorial_model_result.sql",
  "0011_czech_edition.sql",
  "0012_published_media_grant.sql",
] as const;

export const schemaVersion = filenames.length;

export function createMigrator(target: DatabaseTarget, clock = Date.now) {
  const db = connect(target, "migrator");
  return {
    async migrate(to: number = schemaVersion) {
      if (!Number.isSafeInteger(to) || to < 0 || to > schemaVersion) {
        throw new Error("Unknown migration target");
      }
      const migrations = filenames.map((filename, index) => {
        const sql = readFileSync(new URL(`../../db/migrations/${filename}`, import.meta.url), "utf8");
        return {
          version: index + 1, filename, sql,
          checksum: createHash("sha256").update(sql, "utf8").digest("hex"),
        };
      });
      return db.write(async tx => {
        await tx.script(`CREATE TABLE IF NOT EXISTS schema_migration (
          version INTEGER PRIMARY KEY CHECK (version > 0),
          filename TEXT NOT NULL UNIQUE,
          checksum TEXT NOT NULL CHECK (length(checksum)=64 AND checksum NOT GLOB '*[^0-9a-f]*'),
          applied_at INTEGER NOT NULL CHECK (applied_at >= 0)
        ) STRICT`);
        const history = await tx.query("SELECT version, filename, checksum FROM schema_migration ORDER BY version");
        for (const [index, past] of history.entries()) {
          const expected = migrations[index];
          if (!expected || expected.version !== past.version || expected.filename !== past.filename ||
              expected.checksum !== past.checksum) {
            throw new Error("Inconsistent migration history or checksum");
          }
        }
        const from = history.length;
        if (from > to) throw new Error("Migrations cannot run backward");
        const applied: number[] = [];
        for (const migration of migrations.slice(from, to)) {
          const appliedAt = clock();
          await tx.script(migration.sql);
          if (migration.version === 2) {
            const incarnation = randomBytes(16).toString("hex");
            await tx.run("INSERT INTO site_state (singleton, incarnation) VALUES (1,?)", [incarnation]);
            await tx.run("INSERT INTO public_state VALUES (1,?,0,0,0,NULL)", [incarnation]);
          }
          if (migration.version === 3 && await first(tx, "SELECT 1 FROM public_article LIMIT 1")) {
            // Older projections contained mutable URLs. Invalidate any identities that could still serve those results.
            await tx.run("UPDATE site_state SET incarnation=? WHERE singleton=1", [randomBytes(16).toString("hex")]);
            await tx.run("UPDATE job_lease SET expires_at=0");
            await tx.run("DELETE FROM public_change");
            await emitChange(tx, appliedAt, "restore");
          }
          if (migration.version === 5 && await migrateJokeSequences(tx)) {
            await emitChange(tx, appliedAt, "jokes", { visibility: true });
          }
          if (migration.version === 7 && await quarantineOldJokeExtractions(tx)) {
            await emitChange(tx, appliedAt, "jokes", { visibility: true });
          }
          if (migration.version === 12) await backfillPublishedMediaGrants(tx);
          await tx.run("INSERT INTO schema_migration VALUES (?,?,?,?)",
            [migration.version, migration.filename, migration.checksum, appliedAt]);
          applied.push(migration.version);
        }
        if ((await tx.query("PRAGMA foreign_key_check")).length) throw new Error("Migration foreign key violation");
        return { from, to, applied };
      });
    },
    close: () => db.close(),
  };
}
