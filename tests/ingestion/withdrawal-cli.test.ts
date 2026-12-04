import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, linkSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { appendAttemptJournal, readAttemptJournal } from "../../lib/db/attempt-journal";
import { createMigrator } from "../../lib/db/migrator";
import { createReader } from "../../lib/db/reader";
import { createWriter } from "../../lib/db/writer";
import { fixtureTime, offlineMediaOrigin } from "../../scripts/test/mobile-fixture";
import { publishedFixture } from "../../scripts/test/published-fixture";

const requestId = "6948ccc1-8017-4257-b0db-cd98e04aa66c";
const reason = "Offline fixture withdrawal";
const intent = { requestId, actor: userInfo().username, targetKind: "article" as const, targetId: "remove-story", reason };
const target = (filename: string) => ({ kind: "local" as const, filename });

function withdraw(args: string[]) {
  const { PATH, SystemRoot } = process.env;
  const result = spawnSync(process.execPath, ["--import", "tsx", "worker/index.mjs", "withdraw", ...args], {
    env: { PATH, SystemRoot, NODE_ENV: "test" }, encoding: "utf8", timeout: 5000,
  });
  if (result.error) throw result.error;
  return result;
}

function args(file: string, article = intent.targetId, why = reason) {
  return ["--file", file, "--article", article, "--reason", why, "--request-id", requestId];
}

function rejected(result: ReturnType<typeof withdraw>, message: RegExp) {
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toMatch(message);
}

it("withdraws a published article once, invalidates the cursor and replays its durable intent after restore", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-withdraw-"));
  const file = join(dir, "writer.sqlite");
  const journal = file + ".withdrawals.jsonl";
  const snapshot = join(dir, "snapshot.sqlite");
  let now = fixtureTime;
  const clock = () => now;
  const readerOptions = { clock, cursorKey: Buffer.alloc(32, 7) };
  try {
    const migrator = createMigrator(target(file), clock);
    try { await migrator.migrate(); } finally { migrator.close(); }
    const fixture = await publishedFixture(file, join(dir, "media"), clock);
    try {
      for (const [id, source] of [["keep-story", "news-one"], ["remove-story", "news-two"]]) {
        await fixture.schedule(id, source);
        await fixture.writer.publishReady(fixture.fence, { articleId: id, expectedRevision: 1, policyVersion: "fixture" });
        now += 15 * 60_000;
      }
    } finally { fixture.close(); }

    const reader = createReader(target(file), readerOptions);
    try {
      expect(await reader.getArticle(intent.targetId)).not.toBeNull();
      const before = await reader.getState();
      const cursor = (await reader.readFeed({ limit: 1 })).nextCursor;
      expect(cursor).toBeTruthy();
      if (!cursor) throw new Error("Missing test cursor");
      const source = new DatabaseSync(file, { readOnly: true });
      try { await backup(source, snapshot); } finally { source.close(); }

      rejected(withdraw(args(file, "missing-story")), /unknown withdrawal target/i);
      expect(existsSync(journal)).toBe(false);

      // Simulate interruption after fsync and before the database transaction.
      appendAttemptJournal(journal, { kind: "withdrawal", at: now, intent });
      const recorded = readFileSync(journal);
      rejected(withdraw(args(file, intent.targetId, "Conflicting reason")), /request ID conflicts/i);
      expect(await reader.getArticle(intent.targetId)).not.toBeNull();

      const first = withdraw(args(file));
      expect(first.status, first.stderr).toBe(0);
      const receipt = JSON.parse(first.stdout);
      expect(receipt).toMatchObject({ ...intent, affectedArticles: 1, incarnation: before.incarnation });
      expect(await reader.getArticle(intent.targetId)).toBeNull();
      expect((await reader.readFeed({})).timeline.map(card => card.slug)).toEqual(["keep-story"]);
      await expect(reader.readFeed({ cursor })).rejects.toMatchObject({ status: 409 });

      const alias = join(dir, "alias.sqlite");
      symlinkSync(file, alias);
      const replay = withdraw(args(alias));
      expect(replay.status, replay.stderr).toBe(0);
      expect(JSON.parse(replay.stdout)).toEqual(receipt);
      rejected(withdraw(args(file, "keep-story")), /request ID conflicts/i);
      expect(readFileSync(journal)).toEqual(recorded);
      expect(existsSync(alias + ".withdrawals.jsonl")).toBe(false);
      expect((await reader.getState()).revision).toBe(receipt.revision);
    } finally { reader.close(); }

    const restoredReader = createReader(target(snapshot), readerOptions);
    const writer = createWriter(target(snapshot), { clock, mediaDeliveryOrigin: offlineMediaOrigin });
    try {
      expect(await restoredReader.getArticle(intent.targetId)).not.toBeNull();
      const fence = await writer.claim({ job: "withdrawal-replay", dueAt: now, owner: "fixture", ttlMs: 60_000 });
      if (!fence) throw new Error("Missing restore fence");
      const withdrawals = readAttemptJournal(journal).flatMap(entry => entry.kind === "withdrawal" ? [entry.intent] : []);
      await writer.beginRestoredIncarnation(fence, { withdrawals });
      expect(await restoredReader.getArticle(intent.targetId)).toBeNull();
      expect(await restoredReader.getArticle("keep-story")).not.toBeNull();
    } finally {
      writer.close();
      restoredReader.close();
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 20_000);

it("creates a fresh journal intent and rejects a damaged journal before mutating visibility", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-withdraw-journal-"));
  const file = join(dir, "writer.sqlite");
  const journal = file + ".withdrawals.jsonl";
  try {
    const clock = () => fixtureTime;
    const migrator = createMigrator(target(file), clock);
    try { await migrator.migrate(); } finally { migrator.close(); }
    const fixture = await publishedFixture(file, join(dir, "media"), clock);
    try {
      await fixture.schedule(intent.targetId, "news-one");
      await fixture.writer.publishReady(fixture.fence, { articleId: intent.targetId, expectedRevision: 1, policyVersion: "fixture" });
    } finally { fixture.close(); }

    const reader = createReader(target(file), { clock, cursorKey: Buffer.alloc(32, 7) });
    try {
      writeFileSync(journal, "incomplete record", { mode: 0o600 });
      rejected(withdraw(args(file)), /verify the attempt journal/i);
      expect(await reader.getArticle(intent.targetId)).not.toBeNull();
      expect(readFileSync(journal, "utf8")).toBe("incomplete record");
      rmSync(journal);

      const substitute = join(dir, "substitute.jsonl");
      writeFileSync(substitute, "", { mode: 0o600 });
      symlinkSync(substitute, journal);
      rejected(withdraw(args(file)), /verify the attempt journal/i);
      rmSync(journal);
      linkSync(substitute, journal);
      rejected(withdraw(args(file)), /verify the attempt journal/i);
      rmSync(journal);
      expect(readFileSync(substitute, "utf8")).toBe("");
      chmodSync(dir, 0o755);
      rejected(withdraw(args(file)), /verify the attempt journal/i);
      chmodSync(dir, 0o700);
      expect(existsSync(journal)).toBe(false);
      expect(await reader.getArticle(intent.targetId)).not.toBeNull();

      const hardLink = join(dir, "linked.sqlite");
      linkSync(file, hardLink);
      rejected(withdraw(args(hardLink)), /verify the database/i);
      rmSync(hardLink);
      expect(existsSync(hardLink + ".withdrawals.jsonl")).toBe(false);

      const applied = withdraw(args(file));
      expect(applied.status, applied.stderr).toBe(0);
      expect(readAttemptJournal(journal)).toEqual([{ kind: "withdrawal", at: expect.any(Number), intent }]);
      expect(await reader.getArticle(intent.targetId)).toBeNull();
    } finally { reader.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 15_000);

it("rejects malformed, ambiguous and non-local arguments before touching any path", () => {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-withdraw-invalid-"));
  const file = join(dir, "missing.sqlite");
  const journal = file + ".withdrawals.jsonl";
  try {
    const valid = args(file);
    for (const invalid of [[], [...valid.slice(0, -1), "not-a-uuid"], args(file, " "),
      args(file, intent.targetId, " "), [...valid, "--hosted"], [...valid, "--file", file]]) {
      rejected(withdraw(invalid), /withdraw requires --file FILE/i);
    }
    rejected(withdraw(valid), /verify the database/i);
    expect(existsSync(file)).toBe(false);
    expect(existsSync(journal)).toBe(false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 15_000);
