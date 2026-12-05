import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, linkSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import {
  appendAttemptJournal, completeWithdrawalJournalTail, inspectWithdrawalJournal, readAttemptJournal,
} from "../../lib/db/attempt-journal";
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

function args(file: string, article = intent.targetId, why = reason, id = requestId) {
  return ["--file", file, "--article", article, "--reason", why, "--request-id", id];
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

it("keeps a verified final frame and requires the saved intent when early bytes cannot identify it", () => {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-withdraw-early-tail-"));
  const journal = join(dir, "withdrawals.jsonl");
  const entry = { kind: "withdrawal" as const, at: fixtureTime, intent };
  try {
    appendAttemptJournal(journal, entry);
    const frame = readFileSync(journal);
    const timestamp = frame.indexOf(Buffer.from(String(fixtureTime)));
    for (const end of [1, timestamp + 3]) {
      const partial = frame.subarray(0, end);
      writeFileSync(journal, partial);
      expect(inspectWithdrawalJournal(journal)).toEqual({ entries: [], tail: { status: "incomplete", bytes: end } });
      expect(readFileSync(journal)).toEqual(partial);
      completeWithdrawalJournalTail(journal, intent);
      expect(readFileSync(journal).subarray(0, end)).toEqual(partial);
      expect(readAttemptJournal(journal)).toEqual([{ ...entry, at: expect.any(Number) }]);
    }

    writeFileSync(journal, frame.subarray(0, -1));
    expect(() => readAttemptJournal(journal)).toThrow(/incomplete/i);
    expect(inspectWithdrawalJournal(journal)).toEqual({
      entries: [entry], tail: { status: "missing-newline", bytes: frame.length - 1 },
    });
    completeWithdrawalJournalTail(journal, intent);
    expect(readFileSync(journal)).toEqual(frame);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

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

it("keeps the withdrawal journal private in a broker-readable database directory", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-withdraw-shared-"));
  const file = join(dir, "writer.sqlite");
  const journal = file + ".withdrawals.jsonl";
  const clock = () => fixtureTime;
  try {
    const migrator = createMigrator(target(file), clock);
    try { await migrator.migrate(); } finally { migrator.close(); }
    const fixture = await publishedFixture(file, join(dir, "media"), clock);
    try {
      await fixture.schedule(intent.targetId, "news-one");
      await fixture.writer.publishReady(fixture.fence, { articleId: intent.targetId, expectedRevision: 1, policyVersion: "fixture" });
    } finally { fixture.close(); }

    const reader = createReader(target(file), { clock, cursorKey: Buffer.alloc(32, 7) });
    try {
      chmodSync(dir, 0o770);
      rejected(withdraw(args(file)), /verify the attempt journal/i);
      expect(existsSync(journal)).toBe(false);

      chmodSync(dir, 0o750);
      writeFileSync(journal, "", { mode: 0o600 });
      chmodSync(journal, 0o640);
      rejected(withdraw(args(file)), /verify the attempt journal/i);
      expect(readFileSync(journal, "utf8")).toBe("");
      expect(await reader.getArticle(intent.targetId)).not.toBeNull();
      rmSync(journal);

      const applied = withdraw(args(file));
      expect(applied.status, applied.stderr).toBe(0);
      expect(JSON.parse(applied.stdout)).toMatchObject({ ...intent, affectedArticles: 1 });
      const created = statSync(journal);
      expect(created.mode & 0o777).toBe(0o600);
      expect(created.uid).toBe(userInfo().uid);
      expect(created.nlink).toBe(1);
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

it("replays the verified withdrawal prefix and explicitly completes an interrupted final frame", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-withdraw-torn-"));
  const file = join(dir, "writer.sqlite");
  const journal = file + ".withdrawals.jsonl";
  const snapshot = join(dir, "snapshot.sqlite");
  const earlier = [
    { ...intent, targetId: "earlier-story-one", requestId: "268bd360-0ca7-484a-a0ff-9bc5a88db9c2" },
    { ...intent, targetId: "earlier-story-two", requestId: "603b008c-bd7d-431c-b549-fae056b12962" },
  ];
  const pending = { ...intent, reason: "Přesný důvod" };
  let now = fixtureTime;
  const clock = () => now;
  const readerOptions = { clock, cursorKey: Buffer.alloc(32, 7) };
  try {
    const migrator = createMigrator(target(file), clock);
    try { await migrator.migrate(); } finally { migrator.close(); }
    const fixture = await publishedFixture(file, join(dir, "media"), clock);
    try {
      for (const [index, story] of [...earlier, pending].entries()) {
        await fixture.schedule(story.targetId, index === 1 ? "news-two" : "news-one");
        await fixture.writer.publishReady(fixture.fence, {
          articleId: story.targetId, expectedRevision: 1, policyVersion: "fixture",
        });
        now += 15 * 60_000;
      }
    } finally { fixture.close(); }

    const source = new DatabaseSync(file, { readOnly: true });
    try { await backup(source, snapshot); } finally { source.close(); }

    for (const prior of earlier) {
      const result = withdraw(args(file, prior.targetId, prior.reason, prior.requestId));
      expect(result.status, result.stderr).toBe(0);
    }
    const priorBytes = readFileSync(journal);
    const frame = join(dir, "frame.jsonl");
    appendAttemptJournal(frame, { kind: "withdrawal", at: now, intent: pending });
    const frameBytes = readFileSync(frame);
    // Split inside the UTF-8 bytes for the first non-ASCII character.
    const tornLength = frameBytes.indexOf(Buffer.from("ř")) + 1;
    appendFileSync(journal, frameBytes.subarray(0, tornLength));
    const tornJournal = readFileSync(journal);

    expect(() => readAttemptJournal(journal)).toThrow(/incomplete/i);
    const inspected = inspectWithdrawalJournal(journal);
    expect(inspected.entries.map(entry => entry.intent)).toEqual(earlier);
    expect(inspected.tail).toEqual({ status: "incomplete", bytes: tornLength });
    const reader = createReader(target(snapshot), readerOptions);
    const writer = createWriter(target(snapshot), { clock, mediaDeliveryOrigin: offlineMediaOrigin });
    try {
      const fence = await writer.claim({ job: "withdrawal-replay", dueAt: now, owner: "fixture", ttlMs: 60_000 });
      if (!fence) throw new Error("Missing restore fence");
      await writer.beginRestoredIncarnation(fence, { withdrawals: inspected.entries.map(entry => entry.intent) });
      for (const prior of earlier) expect(await reader.getArticle(prior.targetId)).toBeNull();
      expect(await reader.getArticle(pending.targetId)).not.toBeNull();
    } finally {
      writer.close();
      reader.close();
    }

    rejected(withdraw(args(file, pending.targetId, pending.reason)), /incomplete.*recover-tail/i);
    rejected(withdraw([...args(file, pending.targetId, pending.reason, "1ce38aff-bc99-485e-a027-2a928e990fc1"),
      "--recover-tail"]), /saved request/i);
    expect(readFileSync(journal)).toEqual(tornJournal);
    const repaired = withdraw([...args(file, pending.targetId, pending.reason), "--recover-tail"]);
    expect(repaired.status, repaired.stderr).toBe(0);
    expect(JSON.parse(repaired.stdout)).toMatchObject({ ...pending, affectedArticles: 1 });
    expect(readFileSync(journal)).toEqual(Buffer.concat([priorBytes, frameBytes]));
    expect(readAttemptJournal(journal).at(-1)).toEqual({ kind: "withdrawal", at: now, intent: pending });
    const retry = withdraw(args(file, pending.targetId, pending.reason));
    expect(retry.status, retry.stderr).toBe(0);
    expect(JSON.parse(retry.stdout)).toEqual(JSON.parse(repaired.stdout));

    const corruptFrame = Buffer.from(frameBytes);
    corruptFrame[corruptFrame.length - 4] = corruptFrame[corruptFrame.length - 4] === 48 ? 49 : 48;
    for (const corrupt of [corruptFrame, corruptFrame.subarray(0, -1)]) {
      const corruptJournal = Buffer.concat([priorBytes, corrupt]);
      writeFileSync(journal, corruptJournal);
      expect(() => inspectWithdrawalJournal(journal)).toThrow(/checksum/i);
      rejected(withdraw([...args(file, pending.targetId, pending.reason), "--recover-tail"]), /verify the attempt journal/i);
      expect(readFileSync(journal)).toEqual(corruptJournal);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 20_000);

it("replays a recovered withdrawal when the saved article did not exist in the snapshot", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-withdraw-missing-original-"));
  const file = join(dir, "writer.sqlite");
  const snapshot = join(dir, "snapshot.sqlite");
  const adjacent = snapshot + ".withdrawals.jsonl";
  const detached = join(dir, "detached-withdrawals.jsonl");
  const delayedFrame = join(dir, "delayed-frame.jsonl");
  const pending = {
    ...intent, requestId: "e35d7fbf-1aa1-4407-a2d5-d6ba4da38ef6",
    actor: "original-operator", targetId: "created-after-snapshot", reason: "Saved exact reason",
  };
  let now = fixtureTime;
  const clock = () => now;
  const readerOptions = { clock, cursorKey: Buffer.alloc(32, 7) };
  try {
    const migrator = createMigrator(target(file), clock);
    try { await migrator.migrate(); } finally { migrator.close(); }
    const fixture = await publishedFixture(file, join(dir, "media"), clock);
    try {
      for (const id of ["keep-story", intent.targetId]) {
        await fixture.schedule(id, "news-one");
        await fixture.writer.publishReady(fixture.fence, { articleId: id, expectedRevision: 1, policyVersion: "fixture" });
        now += 15 * 60_000;
      }
      const source = new DatabaseSync(file, { readOnly: true });
      try { await backup(source, snapshot); } finally { source.close(); }

      await fixture.schedule(pending.targetId, "news-two");
      await fixture.writer.publishReady(fixture.fence, {
        articleId: pending.targetId, expectedRevision: 1, policyVersion: "fixture",
      });
      await fixture.writer.withdraw(fixture.fence, intent);
      appendAttemptJournal(adjacent, { kind: "withdrawal", at: now, intent });
      appendAttemptJournal(delayedFrame, { kind: "withdrawal", at: now, intent: pending });
    } finally { fixture.close(); }
    rmSync(file);

    const earlier = readFileSync(adjacent);
    const final = readFileSync(delayedFrame);
    const torn = Buffer.concat([earlier, final.subarray(0, -20)]);
    writeFileSync(adjacent, torn);
    writeFileSync(detached, torn, { mode: 0o600 });
    rejected(withdraw([...args(snapshot, pending.targetId, pending.reason, pending.requestId), "--recover-tail"]),
      /unknown withdrawal target/i);
    expect(readFileSync(adjacent)).toEqual(torn);
    expect(inspectWithdrawalJournal(detached)).toMatchObject({
      entries: [{ kind: "withdrawal", intent }], tail: { status: "incomplete" },
    });

    const runbook = readFileSync("ops/ingestion/README.md", "utf8");
    const [, instructions] = /```sh\n(WITHDRAWAL_RECOVERY_ACTOR=[\s\S]*?)\n```/.exec(runbook) ?? [];
    expect(instructions, "missing detached repair command in the ingestion runbook").toBeTruthy();
    if (!instructions) throw new Error("Missing detached repair command");
    const runRepair = (actor: string) => {
      const { PATH } = process.env;
      const result = spawnSync("/bin/sh", ["-c", instructions], {
        env: {
          PATH, NODE_ENV: "test", withdrawal_journal_copy: detached, original_actor: actor, original_request_id: pending.requestId,
          original_article_id: pending.targetId, original_reason: pending.reason,
        },
        encoding: "utf8", timeout: 5000,
      });
      if (result.error) throw result.error;
      return result;
    };
    expect(runRepair("wrong-actor").status).toBe(1);
    expect(readFileSync(detached)).toEqual(torn);
    const repaired = runRepair(pending.actor);
    expect(repaired.status, repaired.stderr).toBe(0);
    expect(readFileSync(detached)).toEqual(Buffer.concat([earlier, final]));
    expect(readFileSync(adjacent)).toEqual(torn);

    const reader = createReader(target(snapshot), readerOptions);
    const writer = createWriter(target(snapshot), { clock, mediaDeliveryOrigin: offlineMediaOrigin });
    try {
      expect(await reader.getArticle(pending.targetId)).toBeNull();
      expect(await reader.getArticle(intent.targetId)).not.toBeNull();
      const fence = await writer.claim({ job: "withdrawal-replay", dueAt: now, owner: "fixture", ttlMs: 60_000 });
      if (!fence) throw new Error("Missing restore fence");
      const withdrawals = readAttemptJournal(detached).flatMap(entry => entry.kind === "withdrawal" ? [entry.intent] : []);
      await writer.beginRestoredIncarnation(fence, { withdrawals });

      expect((await reader.readFeed({})).timeline.map(card => card.slug)).toEqual(["keep-story"]);
      const receiptFence = await writer.claim({ job: "verify-receipt", dueAt: now, owner: "fixture", ttlMs: 60_000 });
      if (!receiptFence) throw new Error("Missing receipt verification fence");
      expect(await writer.withdraw(receiptFence, intent)).toMatchObject({ ...intent, affectedArticles: 1 });
      expect(await writer.withdraw(receiptFence, pending)).toMatchObject({ ...pending, affectedArticles: 0 });
    } finally {
      writer.close();
      reader.close();
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 20_000);
