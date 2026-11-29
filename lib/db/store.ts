import { createHash, randomUUID } from "node:crypto";
import type { Row, Session, Value } from "./connection";
import type { DbState, Fence, PublicChange, RefreshKind, TextVersion } from "./types";

export class DbError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

export function integer(value: number, name: string, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new DbError(`Invalid ${name}`, 400);
  return value;
}

export function nonempty(value: string, name: string, max = 256) {
  if (typeof value !== "string" || !value.trim() || value.length > max || value.includes("\u0000")) {
    throw new DbError(`Invalid ${name}`, 400);
  }
  return value;
}

export function https(value: string, name: string) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.hash) return value;
  } catch {
    // Report an invalid field without echoing it.
  }
  throw new DbError(`Invalid ${name}`, 400);
}

export function checkDigest(value: string, name = "digest") {
  if (!/^[a-f0-9]{64}$/.test(value)) throw new DbError(`Invalid ${name}`, 400);
  return value;
}

export function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function array(values: string[], field: string, max = 100, textMax = 4096) {
  if (!Array.isArray(values) || values.length > max) throw new DbError(`Invalid ${field}`, 400);
  for (const value of values) nonempty(value, field, textMax);
  return JSON.stringify(values);
}

export function completeText(input: TextVersion) {
  if (!/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(input.language)) throw new DbError("Invalid language", 400);
  nonempty(input.headline, "headline", 2048);
  nonempty(input.perex, "perex", 8192);
  if (!input.paragraphs.length) throw new DbError("Whole text required", 400);
  array(input.paragraphs, "paragraphs", 1000, 20000);
  array(input.captions, "captions", 250, 8192);
}

export function required(row: Row | undefined, message: string): Row {
  if (!row) throw new DbError(message);
  return row;
}

export function str(row: Row, field: string): string {
  const value = row[field];
  if (typeof value !== "string") throw new Error(`Invalid database field ${field}`);
  return value;
}

export function optionalStr(row: Row, field: string): string | null {
  const value = row[field];
  return value === null ? null : str(row, field);
}

export function num(row: Row, field: string): number {
  const value = row[field];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new Error(`Invalid database field ${field}`);
  return value;
}

export function optionalNum(row: Row, field: string): number | null {
  return row[field] === null ? null : num(row, field);
}

export function parse<T>(row: Row, field: string): T {
  return JSON.parse(str(row, field)) as T;
}

export async function first(tx: Session, sql: string, args: Value[] = []) {
  return (await tx.query(sql, args))[0];
}

export async function expectChange(tx: Session, sql: string, args: Value[] = []) {
  if (await tx.run(sql, args) !== 1) throw new DbError("Stale database revision");
}

export function mapState(row: Row): DbState {
  return {
    incarnation: str(row, "incarnation"), revision: num(row, "revision"),
    visibilityEpoch: num(row, "visibility_epoch"), lastReleaseSeq: num(row, "last_release_seq"),
    lastReleaseAt: optionalNum(row, "last_release_at"),
  };
}

export async function siteState(tx: Session) {
  return mapState(required(await first(tx, "SELECT * FROM site_state WHERE singleton=1"), "Database needs migration"));
}

export async function assertFence(tx: Session, fence: Fence, now: number) {
  const row = await first(tx, `SELECT 1 AS valid FROM job_lease JOIN site_state ON site_state.singleton=1
    WHERE name=? AND owner=? AND token=? AND expires_at>? AND incarnation=?`,
    [fence.job, fence.owner, fence.token, now, fence.incarnation]);
  if (!row) throw new DbError("Stale or expired fence");
}

export async function syncPublicState(tx: Session, state: DbState) {
  await expectChange(tx, `UPDATE public_state SET incarnation=?, revision=?, visibility_epoch=?,
    last_release_seq=?, last_release_at=? WHERE singleton=1`,
    [state.incarnation, state.revision, state.visibilityEpoch, state.lastReleaseSeq, state.lastReleaseAt]);
}

export async function emitChange(tx: Session, now: number, kind: RefreshKind, options: {
  visibility?: boolean; slugs?: string[]; categoryIds?: string[];
} = {}): Promise<PublicChange> {
  const state = await siteState(tx);
  state.revision = integer(state.revision + Number(kind !== "restore"), "revision");
  state.visibilityEpoch = integer(state.visibilityEpoch + Number(options.visibility ?? false), "visibility epoch");
  await expectChange(tx, "UPDATE site_state SET revision=?, visibility_epoch=? WHERE singleton=1",
    [state.revision, state.visibilityEpoch]);
  await syncPublicState(tx, state);
  const id = randomUUID();
  const slugs = options.slugs ?? [];
  const categoryIds = options.categoryIds ?? [];
  const scopes = [id, state.incarnation, state.revision, kind, array(slugs, "slugs"), array(categoryIds, "categories")];
  await tx.run("INSERT INTO public_change VALUES (?,?,?,?,?,?)", scopes);
  await tx.run(`INSERT INTO refresh_event
    (id,incarnation,revision,kind,slugs,categories,created_at,next_retry_at) VALUES (?,?,?,?,?,?,?,?)`,
    [...scopes, now, now]);
  return { id, incarnation: state.incarnation, revision: state.revision, kind, slugs, categoryIds };
}

export function verifyVisibility(state: DbState, expected?: Pick<DbState, "visibilityEpoch" | "incarnation">) {
  if (expected && (state.incarnation !== expected.incarnation || state.visibilityEpoch !== expected.visibilityEpoch)) {
    throw new DbError("Publication changed. Restart from the first page.");
  }
}

export function placeholders(count: number) {
  return Array(count).fill("?").join(",");
}
