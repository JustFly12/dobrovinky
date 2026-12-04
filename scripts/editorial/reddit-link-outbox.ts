import { closeSync, fsyncSync, linkSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sha256 } from "../../lib/ingestion/discovery";
import { linkPublisher, uploadedLinkBatchLimit } from "../../lib/ingestion/sources";

function writeBatch(destination: string, payload: string) {
  const temporary = mkdtempSync(join(dirname(destination), ".link-batch-"));
  const filename = join(temporary, "batch.json");
  try {
    const fd = openSync(filename, "wx", 0o600);
    try {
      writeFileSync(fd, payload);
      fsyncSync(fd);
    } finally { closeSync(fd); }
    try {
      linkSync(filename, destination);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (readFileSync(destination, "utf8") !== payload) {
        throw new Error("Existing outbox file differs from the recorded batch: " + destination);
      }
    }
  } finally { rmSync(temporary, { recursive: true, force: true }); }
}

export function stageRedditLinks(directory: string, links: readonly string[]) {
  const outbox = resolve(directory);
  mkdirSync(outbox, { recursive: true, mode: 0o700 });
  const stateFile = join(outbox, ".reddit-links.sqlite");
  closeSync(openSync(stateFile, "a", 0o600));
  const db = new DatabaseSync(stateFile, { timeout: 5000 });
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS staged_url (canonical TEXT PRIMARY KEY NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS link_batch (
        id TEXT PRIMARY KEY NOT NULL,
        payload TEXT NOT NULL,
        exported INTEGER NOT NULL DEFAULT 0
      ) STRICT;
    `);
    db.exec("BEGIN IMMEDIATE");
    const add = db.prepare("INSERT INTO staged_url VALUES (?) ON CONFLICT(canonical) DO NOTHING");
    const fresh: string[] = [];
    for (const link of links) {
      const target = linkPublisher(link);
      if (target && add.run(target.canonical.href).changes) fresh.push(link);
    }
    const insertBatch = db.prepare("INSERT INTO link_batch (id, payload) VALUES (?, ?)");
    for (let offset = 0; offset < fresh.length; offset += uploadedLinkBatchLimit) {
      const payload = JSON.stringify(fresh.slice(offset, offset + uploadedLinkBatchLimit), null, 2) + "\n";
      insertBatch.run(sha256(payload), payload);
    }
    db.exec("COMMIT");

    // Keep the pending payload durable until its complete file is visible.
    db.exec("BEGIN IMMEDIATE");
    const pending = db.prepare("SELECT id, payload FROM link_batch WHERE exported=0 ORDER BY rowid").all() as
      Array<{ id: string; payload: string }>;
    const markExported = db.prepare("UPDATE link_batch SET exported=1 WHERE id=?");
    const batches: string[] = [];
    for (const { id, payload } of pending) {
      const destination = join(outbox, `publisher-links-${id}.json`);
      writeBatch(destination, payload);
      markExported.run(id);
      batches.push(destination);
    }
    db.exec("COMMIT");
    return { newLinks: fresh.length, batches };
  } finally { db.close(); }
}
