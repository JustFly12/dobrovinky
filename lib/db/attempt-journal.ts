import {
  closeSync, constants, fstatSync, fsyncSync, mkdirSync, openSync, readFileSync, writeSync,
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

export function appendAttemptJournal(path: string, entry: AttemptJournalEntry) {
  checkShape(entry);
  const payload = JSON.stringify(entry);
  const line = Buffer.from(`${JSON.stringify({ version: 1, payload, checksum: digest(payload) })}\n`);
  if (line.length > maxLineBytes) throw new Error("Attempt journal record exceeds bound");
  const parent = dirname(path);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const fd = openSync(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
  try {
    if (checkFile(fd) + line.length > maxJournalBytes) throw new Error("Attempt journal exceeds bound");
    if (writeSync(fd, line) !== line.length) throw new Error("Incomplete attempt journal write");
    fsyncSync(fd);
  } finally { closeSync(fd); }
  const dir = openSync(parent, constants.O_RDONLY | constants.O_DIRECTORY);
  try { fsyncSync(dir); } finally { closeSync(dir); }
}

export function readAttemptJournal(path: string): AttemptJournalEntry[] {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    if (checkFile(fd) > maxJournalBytes) throw new Error("Attempt journal exceeds bound");
    const data = readFileSync(fd, "utf8");
    if (!data) return [];
    if (!data.endsWith("\n")) throw new Error("Incomplete attempt journal record");
    return data.slice(0, -1).split("\n").map(line => {
      if (Buffer.byteLength(line, "utf8") > maxLineBytes) throw new Error("Attempt journal record exceeds bound");
      const record = JSON.parse(line);
      if (record.version !== 1 || typeof record.payload !== "string" || record.checksum !== digest(record.payload)) {
        throw new Error("Invalid attempt journal checksum");
      }
      const entry = JSON.parse(record.payload) as AttemptJournalEntry;
      checkShape(entry);
      return entry;
    });
  } finally { closeSync(fd); }
}
