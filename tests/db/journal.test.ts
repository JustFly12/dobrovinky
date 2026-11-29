import { appendFileSync, chmodSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";

it("persists recovery intents separately and fails closed on a damaged journal", async () => {
  const { appendAttemptJournal, readAttemptJournal } = await import("../../lib/db/attempt-journal");
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-journal-"));
  const path = join(dir, "journal", "attempts.jsonl");
  const entry = { kind: "withdrawal" as const, at: 1000, intent: {
    requestId: "one", actor: "operator", targetKind: "publisher" as const, targetId: "p", reason: "fixture",
  } };
  try {
    await expect(async () => readAttemptJournal(path)).rejects.toThrow();
    appendAttemptJournal(path, entry);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readAttemptJournal(path)).toEqual([entry]);
    chmodSync(path, 0o644);
    expect(() => appendAttemptJournal(path, entry)).toThrow(/permissions/i);
    chmodSync(path, 0o600);
    appendFileSync(path, "broken");
    expect(() => readAttemptJournal(path)).toThrow(/incomplete/i);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
