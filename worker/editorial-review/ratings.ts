import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Story } from "./story";

export interface Rating {
  revision: number;
  supersedes: number | null;
  actor: "owner";
  ratedAt: string;
  score: number;
  reason: string;
  story: Story & { hostedArticle?: { url: string; textSha256: string } };
}

export const maxReasonLength = 1200;

interface RatingRow {
  revision: number;
  supersedes: number | null;
  actor: "owner";
  rated_at: string;
  score: number;
  reason: string;
  snapshot: string;
}

function decode(row: RatingRow): Rating {
  return {
    revision: row.revision, supersedes: row.supersedes, actor: row.actor,
    ratedAt: row.rated_at, score: row.score, reason: row.reason, story: JSON.parse(row.snapshot) as Rating["story"],
  };
}

export function openRatings(filename: string) {
  mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  // Pre-create with private permissions. SQLite creates journal files with matching permissions.
  try {
    closeSync(openSync(filename, "wx", 0o600));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const db = new DatabaseSync(filename, { enableForeignKeyConstraints: true, timeout: 5000 });
  try {
    const unrelated = db.prepare(`SELECT 1 FROM sqlite_schema
      WHERE name NOT GLOB 'sqlite_*' AND name NOT IN ('rating_revisions', 'rating_story_history') LIMIT 1`).get();
    if (unrelated) throw new Error("Choose a dedicated ratings database.");
    db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS rating_revisions (
        revision INTEGER PRIMARY KEY,
        supersedes INTEGER REFERENCES rating_revisions(revision) UNIQUE,
        actor TEXT NOT NULL DEFAULT 'owner' CHECK (actor = 'owner'),
        rated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        story_id TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 5),
        reason TEXT NOT NULL,
        snapshot TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS rating_story_history
        ON rating_revisions(story_id, content_hash, revision DESC);
    `);
  } catch (error) {
    db.close();
    throw error;
  }

  const all = db.prepare("SELECT * FROM rating_revisions ORDER BY revision");
  const byRevision = db.prepare("SELECT * FROM rating_revisions WHERE revision = ?");
  const latestRow = db.prepare(`SELECT * FROM rating_revisions
    WHERE story_id = ? AND content_hash = ? ORDER BY revision DESC LIMIT 1`);
  const insert = db.prepare(`INSERT INTO rating_revisions
    (supersedes, story_id, content_hash, score, reason, snapshot)
    VALUES (?, ?, ?, ?, ?, ?) RETURNING *`);

  function latest(id: string, hash: string) {
    const row = latestRow.get(id, hash) as unknown as RatingRow | undefined;
    return row && decode(row);
  }

  return {
    latest,
    revision(revision: number) {
      const row = byRevision.get(revision) as unknown as RatingRow | undefined;
      return row && decode(row);
    },
    revisions() {
      return (all.all() as unknown as RatingRow[]).map(decode);
    },
    save({ story, score, reason, previous }: {
      story: Story; score: number; reason: string; previous: number | null;
    }) {
      if (!Number.isInteger(score) || score < 0 || score > 5) throw new Error("Invalid score");
      if (reason.length > maxReasonLength || reason.includes("\0")) throw new Error("Invalid reason");
      db.exec("BEGIN IMMEDIATE");
      try {
        const current = latest(story.id, story.contentHash);
        if ((current?.revision ?? null) !== previous) {
          db.exec("ROLLBACK");
          return null;
        }
        const row = insert.get(previous, story.id, story.contentHash, score, reason.trim(), JSON.stringify(story));
        const rating = decode(row as unknown as RatingRow);
        db.exec("COMMIT");
        return rating;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    close() {
      db.close();
    },
  };
}

export type Ratings = ReturnType<typeof openRatings>;
