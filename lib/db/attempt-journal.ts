import {
  closeSync, constants, fstatSync, fsyncSync, mkdirSync, openSync, readFileSync, readSync, writeSync,
} from "node:fs";
import { dirname } from "node:path";
import { digest, integer } from "./store";
import type { ObjectOperation, UsageReservation, WithdrawalIntent } from "./types";

export type AttemptJournalEntry =
  | { kind: "withdrawal"; at: number; intent: WithdrawalIntent }
  | { kind: "usage"; at: number; attempt: UsageReservation }
  | { kind: "object"; at: number; attempt: ObjectOperation; recovery?: boolean };

const maxLineBytes = 32_768;
const maxJournalBytes = 64 * 1024 * 1024;
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const withdrawalPrefix = Buffer.from(String.raw`{"version":1,"payload":"{\"kind\":\"withdrawal\",\"at\":`);
const attemptPrefixes = ["usage", "object"].map(kind =>
  Buffer.from(String.raw`{"version":1,"payload":"{\"kind\":\"${kind}\",\"at\":`));

type WithdrawalEntry = Extract<AttemptJournalEntry, { kind: "withdrawal" }>;

export class WithdrawalTailMismatch extends Error {}

function checkFile(fd: number) {
  const stat = fstatSync(fd);
  if (!stat.isFile() || (stat.mode & 0o077) !== 0 || stat.nlink !== 1 ||
    (process.getuid !== undefined && stat.uid !== process.getuid())) {
    throw new Error("Attempt journal requires owner-only regular-file permissions");
  }
  return stat.size;
}

function checkShape(entry: AttemptJournalEntry) {
  integer(entry.at, "journal timestamp");
  switch (entry.kind) {
    case "withdrawal":
      if (!entry.intent?.requestId) throw new Error("Invalid withdrawal entry");
      break;
    case "usage":
      if (!entry.attempt?.requestId || !Array.isArray(entry.attempt.possibleChargedDays)) throw new Error("Invalid usage entry");
      break;
    case "object":
      if (!entry.attempt?.id || !entry.attempt?.period) throw new Error("Invalid object entry");
      break;
    default:
      throw new Error("Unknown journal entry kind");
  }
}

function encodeFrame(entry: AttemptJournalEntry) {
  checkShape(entry);
  const payload = JSON.stringify(entry);
  const line = Buffer.from(`${JSON.stringify({ version: 1, payload, checksum: digest(payload) })}\n`);
  if (line.length > maxLineBytes) throw new Error("Attempt journal record exceeds bound");
  return line;
}

function syncDirectory(path: string) {
  const dir = openSync(dirname(path), constants.O_RDONLY | constants.O_DIRECTORY);
  try { fsyncSync(dir); } finally { closeSync(dir); }
}

export function appendAttemptJournal(path: string, entry: AttemptJournalEntry) {
  const line = encodeFrame(entry);
  const parent = dirname(path);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const fd = openSync(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
  try {
    if (checkFile(fd) + line.length > maxJournalBytes) throw new Error("Attempt journal exceeds bound");
    if (writeSync(fd, line) !== line.length) throw new Error("Incomplete attempt journal write");
    fsyncSync(fd);
  } finally { closeSync(fd); }
  syncDirectory(path);
}

function readData(fd: number) {
  if (checkFile(fd) > maxJournalBytes) throw new Error("Attempt journal exceeds bound");
  const data = readFileSync(fd);
  if (data.length > maxJournalBytes) throw new Error("Attempt journal exceeds bound");
  return data;
}

function decodeFrame(line: string): AttemptJournalEntry {
  if (Buffer.byteLength(line, "utf8") > maxLineBytes) throw new Error("Attempt journal record exceeds bound");
  const record = JSON.parse(line);
  if (record.version !== 1 || typeof record.payload !== "string" || record.checksum !== digest(record.payload)) {
    throw new Error("Invalid attempt journal checksum");
  }
  const entry = JSON.parse(record.payload) as AttemptJournalEntry;
  checkShape(entry);
  return entry;
}

function decodeFrames(data: Buffer) {
  if (!data.length) return [];
  return utf8.decode(data.subarray(0, -1)).split("\n").map(decodeFrame);
}

export function readAttemptJournal(path: string): AttemptJournalEntry[] {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const data = readData(fd);
    if (data.length && data.at(-1) !== 10) throw new Error("Incomplete attempt journal record");
    return decodeFrames(data);
  } finally { closeSync(fd); }
}

function asWithdrawal(entry: AttemptJournalEntry): WithdrawalEntry {
  if (entry.kind !== "withdrawal") throw new Error("Expected an article withdrawal journal");
  return entry;
}

export function readJournalCutoff(
  fd: number, journal: "attempts" | "withdrawals", onCompleteFrame?: (entry: AttemptJournalEntry) => void,
) {
  const size = checkFile(fd);
  if (size > maxJournalBytes) throw new Error("Attempt journal exceeds bound");
  const data = Buffer.alloc(size);
  for (let offset = 0; offset < size;) {
    const bytes = readSync(fd, data, offset, size - offset, offset);
    if (!bytes) throw new Error("Attempt journal changed during read");
    offset += bytes;
  }

  function verifyFrame(line: Buffer) {
    if (line.length >= maxLineBytes) throw new Error("Attempt journal record exceeds bound");
    const entry = decodeFrame(utf8.decode(line));
    if ((journal === "withdrawals") !== (entry.kind === "withdrawal")) {
      throw new Error("Unexpected entry kind for journal cutoff");
    }
    return entry;
  }

  let start = 0;
  let completeFrames = 0;
  for (let end = data.indexOf(10); end !== -1; end = data.indexOf(10, start)) {
    const entry = verifyFrame(data.subarray(start, end));
    onCompleteFrame?.(entry);
    start = end + 1;
    completeFrames++;
  }
  const tail = data.subarray(start);
  if (!tail.length) return { data, completeFrames, tail: null };
  if (tail.length >= maxLineBytes) throw new Error("Attempt journal record exceeds bound");

  try {
    // Detect complete JSON even when an invalid code point would need replacement.
    JSON.parse(tail.toString("utf8"));
  } catch {
    const prefixes = journal === "withdrawals" ? [withdrawalPrefix] : attemptPrefixes;
    if (!prefixes.some(prefix => tail.subarray(0, prefix.length).equals(prefix.subarray(0, tail.length)))) {
      throw new Error("Invalid attempt journal tail");
    }
    // A final UTF-8 code point may be torn. Earlier bytes must decode.
    new TextDecoder("utf-8", { fatal: true }).decode(tail, { stream: true });
    return { data, completeFrames, tail: { status: "incomplete" as const, bytes: tail.length } };
  }
  verifyFrame(tail);
  return { data, completeFrames, tail: { status: "missing-newline" as const, bytes: tail.length } };
}

function scanWithdrawalData(data: Buffer) {
  const end = data.lastIndexOf(10) + 1;
  const tail = data.subarray(end);
  if (tail.length >= maxLineBytes) throw new Error("Attempt journal record exceeds bound");
  const entries = decodeFrames(data.subarray(0, end)).map(asWithdrawal);
  if (!tail.length) return { entries, tail, finalEntry: undefined };

  try {
    JSON.parse(tail.toString("utf8"));
  } catch {
    // An incomplete UTF-8 code point at the end is allowed only as part of an unresolved tail.
    const prefixLength = Math.min(tail.length, withdrawalPrefix.length);
    if (!tail.subarray(0, prefixLength).equals(withdrawalPrefix.subarray(0, prefixLength))) {
      throw new Error("Invalid withdrawal journal tail");
    }
    return { entries, tail, finalEntry: undefined };
  }
  const finalEntry = asWithdrawal(decodeFrame(utf8.decode(tail)));
  return { entries, tail, finalEntry };
}

export function inspectWithdrawalJournal(path: string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const { entries, tail, finalEntry } = scanWithdrawalData(readData(fd));
    if (finalEntry) entries.push(finalEntry);
    return {
      entries,
      tail: tail.length ? { status: finalEntry ? "missing-newline" as const : "incomplete" as const, bytes: tail.length } : null,
    };
  } finally { closeSync(fd); }
}

export function completeWithdrawalJournalTail(path: string, intent: WithdrawalIntent): WithdrawalEntry[] {
  const fd = openSync(path, constants.O_RDWR | constants.O_APPEND | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const data = readData(fd);
    const { entries, tail, finalEntry } = scanWithdrawalData(data);
    if (!tail.length) return entries;
    if (entries.some(entry => entry.intent.requestId === intent.requestId)) throw new WithdrawalTailMismatch();

    // Keep the recorded timestamp when it is present. If its digits were torn,
    // fill only their missing suffix from the recovery time.
    const recoveryTime = String(Date.now());
    const timestamp = /^(\d*)(,?)/.exec(tail.subarray(withdrawalPrefix.length).toString("ascii"));
    const digits = timestamp?.[1] ?? "";
    const recorded = timestamp?.[2] || digits === "0" ? digits : digits + recoveryTime.slice(digits.length);
    const at = finalEntry?.at ?? Number(recorded);
    const entry: WithdrawalEntry = { kind: "withdrawal", at, intent };
    const line = encodeFrame(entry);
    if (!line.subarray(0, tail.length).equals(tail)) throw new WithdrawalTailMismatch();
    const suffix = line.subarray(tail.length);
    if (data.length + suffix.length > maxJournalBytes) throw new Error("Attempt journal exceeds bound");
    if (writeSync(fd, suffix) !== suffix.length) throw new Error("Incomplete attempt journal write");
    fsyncSync(fd);
    syncDirectory(path);
    return [...entries, entry];
  } finally { closeSync(fd); }
}
