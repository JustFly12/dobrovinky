import { closeSync, constants, fsyncSync, lstatSync, openSync, realpathSync, statSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import {
  appendAttemptJournal, completeWithdrawalJournalTail, inspectWithdrawalJournal, WithdrawalTailMismatch,
} from "../../lib/db/attempt-journal";
import { connect } from "../../lib/db/connection";
import { assertFence, first, nonempty } from "../../lib/db/store";
import type { WithdrawalIntent } from "../../lib/db/types";
import { createWriter } from "../../lib/db/writer";

export class WithdrawalCliError extends Error {}

const usage = "withdraw requires --file FILE --article ID --reason TEXT --request-id UUID [--recover-tail]";
const conflict = "Withdrawal request ID conflicts with an existing intent or receipt";

function parseWithdrawal(args: string[]) {
  try {
    const { values, tokens } = parseArgs({ args, tokens: true, options: {
      file: { type: "string" },
      article: { type: "string" },
      reason: { type: "string" },
      "request-id": { type: "string" },
      "recover-tail": { type: "boolean" },
    } });
    const { file, article, reason, "request-id": requestId, "recover-tail": recoverTail = false } = values;
    if (tokens.length !== (recoverTail ? 5 : 4) || !file?.trim() || !article || !reason ||
      !requestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      throw new Error(usage);
    }
    const intent: WithdrawalIntent = {
      requestId: requestId.toLowerCase(), actor: nonempty(userInfo().username, "operator identity"),
      targetKind: "article", targetId: nonempty(article, "article ID"), reason: nonempty(reason, "withdrawal reason", 1024),
    };
    return { file, intent, recoverTail };
  } catch {
    throw new WithdrawalCliError(usage);
  }
}

function persistIntent(database: string, intent: WithdrawalIntent, recoverTail: boolean) {
  try {
    const directory = dirname(database);
    const journal = database + ".withdrawals.jsonl";
    const file = lstatSync(journal, { throwIfNoEntry: false });
    if (file && !file.isFile()) throw new Error("Expected a regular journal file");
    const inspected = file ? inspectWithdrawalJournal(journal) : { entries: [], tail: null };
    if (inspected.tail && !recoverTail) {
      throw new WithdrawalCliError("Incomplete withdrawal journal frame. Use --recover-tail with the saved request.");
    }
    const entries = inspected.tail ? completeWithdrawalJournalTail(journal, intent) : inspected.entries;
    const prior = entries.filter(entry => entry.intent.requestId === intent.requestId);
    if (!prior.length) {
      if (recoverTail) throw new WithdrawalTailMismatch();
      appendAttemptJournal(journal, { kind: "withdrawal", at: Date.now(), intent });
      return;
    }
    for (const entry of prior) {
      if (entry.intent.actor !== intent.actor || entry.intent.targetKind !== intent.targetKind ||
        entry.intent.targetId !== intent.targetId || entry.intent.reason !== intent.reason || entry.intent.publisherDomain !== undefined) {
        throw new WithdrawalCliError(conflict);
      }
    }
    // A previous process may have stopped after writing the record and before either fsync.
    const fd = openSync(journal, constants.O_RDONLY | constants.O_NOFOLLOW);
    try { fsyncSync(fd); } finally { closeSync(fd); }
    const dir = openSync(directory, constants.O_RDONLY | constants.O_DIRECTORY);
    try { fsyncSync(dir); } finally { closeSync(dir); }
  } catch (error) {
    if (error instanceof WithdrawalCliError) throw error;
    if (error instanceof WithdrawalTailMismatch) throw new WithdrawalCliError("Recovery requires the saved request for the final journal frame");
    throw new WithdrawalCliError("Verify the attempt journal and its private operator directory");
  }
}

export async function runWithdrawalCli(args: string[]) {
  const { file, intent, recoverTail } = parseWithdrawal(args);
  const filename = realpathSync(file);
  const database = statSync(filename);
  if (!database.isFile() || database.nlink !== 1) throw new Error("Expected a singly linked regular database file");
  const directory = statSync(dirname(filename));
  // Match backup-cutoff's withdrawal directory permissions: the broker group can read and search.
  if (directory.uid !== userInfo().uid || (directory.mode & 0o7027) !== 0) {
    throw new WithdrawalCliError("Verify the attempt journal and its private operator directory");
  }
  const target = { kind: "local" as const, filename };
  const writer = createWriter(target);
  try {
    const fence = await writer.claim({ job: "operator-withdrawal", owner: intent.actor, dueAt: Date.now(), ttlMs: 60_000 });
    if (!fence) throw new WithdrawalCliError("Another withdrawal is active. Retry with the same request ID.");
    try {
      const conn = connect(target, "writer");
      try {
        // Hold the local write lock through journal admission so even an expired lease
        // cannot allow a conflicting intent to be appended concurrently.
        await conn.write(async tx => {
          await assertFence(tx, fence, Date.now());
          const prior = await first(tx, "SELECT actor,target_kind,target_id,reason FROM admin_action WHERE request_id=?", [intent.requestId]);
          if (prior && (prior.actor !== intent.actor || prior.target_kind !== intent.targetKind ||
            prior.target_id !== intent.targetId || prior.reason !== intent.reason)) throw new WithdrawalCliError(conflict);
          if (!prior && !await first(tx, "SELECT 1 FROM article WHERE id=?", [intent.targetId])) {
            throw new WithdrawalCliError("Unknown withdrawal target article");
          }
          persistIntent(filename, intent, recoverTail);
        });
      } finally { conn.close(); }
      const receipt = await writer.withdraw(fence, intent);
      await writer.finishClaim(fence, "success", 1);
      return receipt;
    } catch (error) {
      await writer.finishClaim(fence, "failure", 0, "withdrawal-work-failed").catch(() => undefined);
      throw error;
    }
  } finally { writer.close(); }
}
