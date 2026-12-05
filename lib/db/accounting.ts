import type { Row, Session } from "./connection";
import { checkDigest, DbError, digest, first, integer, nonempty, num, required, str } from "./store";
import type { CostBalance, ObjectOperation, QuotaBalance, QuotaObservation, UsageReservation, UsageSettlement } from "./types";

const dayCap = 320_000;
const monthCap = 10_000_000;
const physicalCap = 8_000_000_000;
const liveCap = 7_000_000_000;

function validDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day) throw new DbError("Invalid UTC billing day", 400);
  return day;
}

function costCap(period: string) {
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return monthCap;
  validDay(period);
  return dayCap;
}

async function ensureCostPeriod(tx: Session, period: string) {
  const cap = costCap(period);
  await tx.run("INSERT INTO cost_period (period,cap) VALUES (?,?) ON CONFLICT DO NOTHING", [period, cap]);
}

export async function getCostBalance(tx: Session, period: string): Promise<CostBalance> {
  const cap = costCap(period);
  const row = await first(tx, "SELECT cap,confirmed,reserved,unknown FROM cost_period WHERE period=?", [period]);
  const control = required(await first(tx, "SELECT frozen FROM cost_control WHERE singleton=1"), "Cost balance unavailable");
  return { period, limit: row ? num(row, "cap") : cap, confirmed: row ? num(row, "confirmed") : 0,
    reserved: row ? num(row, "reserved") : 0, unknown: row ? num(row, "unknown") : 0, frozen: control.frozen === 1 };
}

export async function reserveUsage(tx: Session, now: number, input: UsageReservation, replay = false) {
  const days = [...new Set(input.possibleChargedDays.map(validDay))].sort();
  if (!days.length || days.length > 32) throw new DbError("Include all possible charged UTC days", 400);
  const periods = [...new Set(days.flatMap(day => [day, day.slice(0, 7)]))];
  const bound = integer(input.boundMicroUsd, "micro-USD bound", 1, monthCap);
  const units = [integer(input.maxInputTokens, "input bound"), integer(input.maxOutputTokens, "output bound"),
    integer(input.otherBillableUnits, "other billable units")];
  const evidenceDigest = input.evidenceDigest === undefined ? null : checkDigest(input.evidenceDigest, "usage evidence digest");
  const payload = [input.logicalWorkId, input.purpose, input.model, input.priceVersion, units, bound, days];
  const payloadDigest = digest(evidenceDigest === null ? payload : [...payload, evidenceDigest]);
  const prior = await first(tx, "SELECT payload_digest,status FROM llm_usage WHERE request_id=?", [input.requestId]);
  if (prior) {
    if (prior.payload_digest !== payloadDigest) throw new DbError("Usage idempotency key conflicts");
    return { requestId: input.requestId, created: false, status: str(prior, "status") as "reserved" | "unknown" | "confirmed" };
  }
  if (!days.includes(new Date(now).toISOString().slice(0, 10))) throw new DbError("Include the dispatch day", 400);
  for (const period of periods) {
    await ensureCostPeriod(tx, period);
    const balance = await getCostBalance(tx, period);
    const total = integer(balance.confirmed + balance.reserved + bound, "combined cost");
    if (!replay && (balance.frozen || total > balance.limit)) {
      throw new DbError("Current cost budget cannot authorize this attempt");
    }
  }
  await tx.run(`INSERT INTO llm_usage (request_id,payload_digest,logical_work_id,purpose,model,price_version,
    max_input,max_output,max_other,bound,status,reserved_at,evidence_digest) VALUES (?,?,?,?,?,?,?,?,?,?,'reserved',?,?)`,
    [nonempty(input.requestId, "usage ID"), payloadDigest, nonempty(input.logicalWorkId, "logical work ID"),
      nonempty(input.purpose, "usage purpose"), nonempty(input.model, "model"), nonempty(input.priceVersion, "price version"),
      ...units, bound, now, evidenceDigest]);
  for (const period of periods) {
    await tx.run("UPDATE cost_period SET reserved=reserved+? WHERE period=?", [bound, period]);
    await tx.run("INSERT INTO usage_period VALUES (?,?)", [input.requestId, period]);
  }
  return { requestId: input.requestId, created: true, status: "reserved" as const };
}

export async function settleUsage(tx: Session, now: number, requestId: string, settlement: UsageSettlement) {
  const row = required(await first(tx, "SELECT * FROM llm_usage WHERE request_id=?", [requestId]), "Unknown usage attempt");
  const status = str(row, "status");
  const bound = num(row, "bound");
  const periods = (await tx.query("SELECT period FROM usage_period WHERE request_id=?", [requestId])).map(r => str(r, "period"));
  if (settlement.kind === "unknown" ||
      (settlement.kind === "confirmed" && settlement.actualOtherBillableUnits == null)) {
    if (status === "reserved") {
      await tx.run("UPDATE llm_usage SET status='unknown' WHERE request_id=?", [requestId]);
      for (const period of periods) await tx.run("UPDATE cost_period SET unknown=unknown+? WHERE period=?", [bound, period]);
    }
    return { requestId, status: status === "confirmed" ? "confirmed" as const : "unknown" as const };
  }
  if (settlement.kind !== "confirmed") throw new DbError("Invalid usage settlement", 400);
  const day = validDay(settlement.chargedDay);
  const month = day.slice(0, 7);
  const input = integer(settlement.inputTokens, "actual input");
  const cached = integer(settlement.cachedTokens, "cached input", 0, input);
  const output = integer(settlement.outputTokens, "actual output");
  const other = integer(settlement.actualOtherBillableUnits!, "actual non-token units");
  const actual = integer(settlement.actualMicroUsd, "actual micro-USD");
  const evidence = nonempty(settlement.evidence, "settlement evidence");
  const payload = [day, input, cached, output, actual, evidence];
  const payloadDigest = digest([...payload, other]);
  if (status === "confirmed") {
    if (row.actual_other === null && row.settlement_digest === digest(payload)) {
      await tx.run("UPDATE llm_usage SET actual_other=?,settlement_digest=? WHERE request_id=?", [other, payloadDigest, requestId]);
      if (other > num(row, "max_other")) await tx.run("UPDATE cost_control SET frozen=1 WHERE singleton=1");
    } else if (row.settlement_digest !== payloadDigest) {
      throw new DbError("Usage settlement idempotency conflict");
    }
    return { requestId, status: "confirmed" as const };
  }
  for (const period of periods) {
    await tx.run("UPDATE cost_period SET reserved=reserved-?,unknown=unknown-? WHERE period=?",
      [bound, status === "unknown" ? bound : 0, period]);
  }
  let exceeded = actual > bound || input > num(row, "max_input") || output > num(row, "max_output") ||
    other > num(row, "max_other") || !periods.includes(day) || !periods.includes(month);
  for (const period of [day, month]) {
    await ensureCostPeriod(tx, period);
    const balance = await getCostBalance(tx, period);
    const confirmed = integer(balance.confirmed + actual, "confirmed cost");
    exceeded ||= integer(confirmed + balance.reserved, "combined cost") > balance.limit;
    await tx.run("UPDATE cost_period SET confirmed=? WHERE period=?", [confirmed, period]);
  }
  if (exceeded) await tx.run("UPDATE cost_control SET frozen=1 WHERE singleton=1");
  await tx.run(`UPDATE llm_usage SET status='confirmed',settled_at=?,charged_day=?,actual_input=?,actual_cached=?,
    actual_output=?,actual_other=?,actual_cost=?,evidence=?,settlement_digest=? WHERE request_id=?`,
    [now, day, input, cached, output, other, actual, evidence, payloadDigest, requestId]);
  return { requestId, status: "confirmed" as const };
}

async function bytesSum(tx: Session, sql: string, args: Array<string | number> = []) {
  return num(required(await first(tx, sql, args), "Balance unavailable"), "bytes");
}

async function objectBytes(tx: Session) {
  return bytesSum(tx, "SELECT coalesce(sum(bytes),0) AS bytes FROM stored_object WHERE state<>'deleted'");
}

export async function liveObjectBytes(tx: Session, candidateImage?: string) {
  return bytesSum(tx, `SELECT coalesce(sum(bytes),0) AS bytes FROM stored_object o WHERE EXISTS (
    SELECT 1 FROM rendition r WHERE r.object_key=o.key AND (r.image_id=? OR EXISTS
      (SELECT 1 FROM article a WHERE a.image_id=r.image_id AND a.state='published')))`, [candidateImage ?? ""]);
}

async function balance(tx: Session, row: Row): Promise<QuotaBalance> {
  const period = str(row, "period");
  const measuredAt = num(row, "measured_at");
  const manifestBytes = await objectBytes(tx);
  const newConfirmedBytes = await bytesSum(tx, `SELECT coalesce(sum(o.bytes),0) AS bytes FROM stored_object o
    WHERE o.state<>'deleted' AND o.created_at>=?`, [measuredAt]);
  const knownPhysicalBytes = Math.max(manifestBytes,
    integer(num(row, "measured_bytes") + newConfirmedBytes, "measured physical bytes"));
  const reservedPutBytes = await bytesSum(tx, `SELECT coalesce(sum(bytes),0) AS bytes FROM object_operation
    WHERE kind IN ('put','copy') AND status IN ('reserved','unknown')`);
  const count = await first(tx, `SELECT count(CASE WHEN class='A' THEN 1 END) AS count_a,
    count(CASE WHEN class='B' THEN 1 END) AS count_b,
    count(CASE WHEN class='A' AND created_at>=? THEN 1 END) AS after_a,
    count(CASE WHEN class='B' AND created_at>=? THEN 1 END) AS after_b
    FROM object_operation WHERE period=?`, [measuredAt, measuredAt, period]);
  const control = await first(tx, "SELECT frozen FROM quota_control WHERE singleton=1");
  return { period, measuredAt, validUntil: num(row, "valid_until"), allocatedBytes: num(row, "allocated_bytes"),
    knownPhysicalBytes, historicalPeakBytes: Math.max(num(row, "peak_bytes"), num(row, "known_peak_bytes"), knownPhysicalBytes),
    reservedPutBytes, liveBytes: await liveObjectBytes(tx),
    usedA: Math.max(num(count!, "count_a"), integer(Math.max(num(row, "floor_a"), num(row, "observed_a")) + num(count!, "after_a"), "class A liability")),
    usedB: Math.max(num(count!, "count_b"), integer(Math.max(num(row, "floor_b"), num(row, "observed_b")) + num(count!, "after_b"), "class B liability")),
    frozen: control?.frozen === 1 };
}

export async function getQuotaBalance(tx: Session, period: string) {
  const row = await first(tx, "SELECT * FROM quota_window WHERE period=?", [period]);
  return row ? balance(tx, row) : null;
}

export async function observeQuota(tx: Session, now: number, input: QuotaObservation) {
  const period = nonempty(input.period, "quota period");
  const start = integer(input.startsAt, "quota period start");
  const end = integer(input.endsAt, "quota period end", start + 1);
  const measured = integer(input.measuredAt, "quota measurement time", start, now);
  const validUntil = integer(input.validUntil, "quota expiry", Math.max(now, measured) + 1, end);
  const cap = integer(input.allocatedBytes, "physical byte allocation", 0, physicalCap);
  const usedBytes = integer(input.measuredPhysicalBytes, "measured physical bytes");
  const peak = integer(input.historicalPeakBytes, "peak physical bytes", usedBytes);
  const limitA = integer(input.classALimit, "class A limit", 0, 100_000);
  const limitB = integer(input.classBLimit, "class B limit", 0, 100_000);
  const observedA = integer(input.usedAUpperBound, "class A observation");
  const observedB = integer(input.usedBUpperBound, "class B observation");
  const recoveryA = integer(input.recoveryA, "class A recovery", 0, limitA);
  const recoveryB = integer(input.recoveryB, "class B recovery", 0, limitB);
  const values = [period, start, end, measured, validUntil, cap, usedBytes, peak, limitA, limitB, observedA, observedB, recoveryA, recoveryB];
  const current = await first(tx, "SELECT * FROM quota_window WHERE period=?", [period]);
  if (current) {
    if (current.starts_at !== start || current.ends_at !== end || measured < num(current, "measured_at")) {
      throw new DbError("Stale or inconsistent quota observation");
    }
    if (measured === current.measured_at) {
      const unchanged = ["valid_until","allocated_bytes","measured_bytes","peak_bytes","limit_a","limit_b",
        "observed_a","observed_b","recovery_a","recovery_b"].every((key, i) => current[key] === values[i + 4]);
      if (!unchanged) throw new DbError("Conflicting quota observation");
      return balance(tx, current);
    }
    if (peak < num(current, "peak_bytes")) throw new DbError("Historical storage peak cannot decrease");
  }
  if (await first(tx, "SELECT 1 FROM quota_window WHERE period<>? AND starts_at<? AND ends_at>?", [period, end, start])) {
    throw new DbError("Overlapping quota periods");
  }
  const priorBalance = current ? await balance(tx, current) : null;
  await tx.run(`INSERT INTO quota_window (service,period,starts_at,ends_at,measured_at,valid_until,allocated_bytes,
    measured_bytes,peak_bytes,limit_a,limit_b,observed_a,observed_b,recovery_a,recovery_b,floor_a,floor_b)
    VALUES ('r2',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(service,period) DO UPDATE SET
    measured_at=excluded.measured_at,valid_until=excluded.valid_until,allocated_bytes=excluded.allocated_bytes,
    measured_bytes=excluded.measured_bytes,peak_bytes=excluded.peak_bytes,limit_a=excluded.limit_a,limit_b=excluded.limit_b,
    observed_a=excluded.observed_a,observed_b=excluded.observed_b,recovery_a=excluded.recovery_a,
    recovery_b=excluded.recovery_b,floor_a=excluded.floor_a,floor_b=excluded.floor_b`,
    [...values, priorBalance?.usedA ?? 0, priorBalance?.usedB ?? 0]);
  return (await getQuotaBalance(tx, period))!;
}

function objectKey(key: string) {
  if (!/^[a-z0-9][a-z0-9._/-]{1,767}$/.test(key) || !key.includes("/") ||
      key.split("/").some(part => !part || part === "." || part === "..")) throw new DbError("Invalid physical object key", 400);
  return key;
}

async function activeQuota(tx: Session, now: number, period?: string) {
  const row = period === undefined
    ? await first(tx, "SELECT * FROM quota_window WHERE starts_at<=? AND ends_at>?", [now, now])
    : await first(tx, "SELECT * FROM quota_window WHERE period=? AND starts_at<=? AND ends_at>?", [period, now, now]);
  if (!row || now < num(row, "measured_at") || now >= num(row, "valid_until")) throw new DbError("Missing or stale quota balance");
  return row;
}

export async function verifyReleaseMediaCapacity(tx: Session, now: number, imageId: string) {
  const row = await activeQuota(tx, now);
  const limit = await balance(tx, row);
  if (limit.frozen || integer(limit.knownPhysicalBytes + limit.reservedPutBytes, "physical bytes") > limit.allocatedBytes ||
      await liveObjectBytes(tx, imageId) > Math.min(limit.allocatedBytes, liveCap)) throw new DbError("Media capacity guard is closed");
}

async function assertProspectiveLive(tx: Session, limits: Awaited<ReturnType<typeof balance>>, prospective: Map<string, number>) {
  let live = limits.liveBytes;
  for (const [key, size] of prospective) {
    const currentlyLive = await first(tx, `SELECT o.bytes FROM stored_object o JOIN rendition r ON r.object_key=o.key
      JOIN article a ON a.image_id=r.image_id AND a.state='published' WHERE o.key=? LIMIT 1`, [key]);
    if (currentlyLive && currentlyLive.bytes !== size) throw new DbError("Conflicting stored object size");
    if (!currentlyLive) live = integer(live + size, "projected live bytes");
  }
  if (live > Math.min(limits.allocatedBytes, liveCap)) throw new DbError("Live media capacity exceeded");
}

export async function verifyProjectedRenditionCapacity(tx: Session, now: number, manifest: { key: string; bytes: number }[]) {
  const limits = await balance(tx, await activeQuota(tx, now));
  if (limits.frozen || limits.knownPhysicalBytes + limits.reservedPutBytes > limits.allocatedBytes) {
    throw new DbError("Media capacity guard is closed");
  }
  await assertProspectiveLive(tx, limits, new Map(manifest.map(entry => [entry.key, entry.bytes])));
}

export function objectReservationBinding(input: ObjectOperation, recovery: boolean) {
  const id = nonempty(input.id, "object operation ID");
  const key = objectKey(input.key);
  const writeBytes = input.kind === "put" || input.kind === "copy";
  if (recovery && (writeBytes || input.kind === "delete")) throw new DbError("Recovery accepts only inventory reads");
  const bytes = writeBytes ? integer(input.bytes, "object size", 1, physicalCap) : 0;
  const fingerprint = writeBytes ? checkDigest(input.digest, "encoded digest") : null;
  const cls = input.kind === "get" || input.kind === "head" ? "B" : "A";
  const prospective = writeBytes ? new Map([[key, bytes]]) : new Map<string, number>();
  if (writeBytes && input.prospectiveLive) {
    if (input.prospectiveLive.length > 5) throw new DbError("Prospective live media exceeds role bound");
    for (const entry of input.prospectiveLive) {
      const prospectiveKey = objectKey(entry.key);
      const size = integer(entry.bytes, "prospective object bytes", 1, physicalCap);
      const existingSize = prospective.get(prospectiveKey);
      if (existingSize !== undefined && existingSize !== size) throw new DbError("Conflicting prospective object size");
      prospective.set(prospectiveKey, size);
    }
  }
  const hash = digest([input.period, input.kind, key, fingerprint, bytes, recovery, [...prospective].sort()]);
  return { id, key, writeBytes, bytes, fingerprint, cls, prospective, hash };
}

export async function reserveObject(tx: Session, now: number, input: ObjectOperation, recovery = false, replay = false) {
  const { id, key, writeBytes, bytes, fingerprint, cls, prospective, hash } = objectReservationBinding(input, recovery);
  const prior = await first(tx, "SELECT payload_digest,status FROM object_operation WHERE id=?", [id]);
  if (prior) {
    if (prior.payload_digest !== hash) throw new DbError("Object operation idempotency key conflicts");
    return { id, created: false, status: str(prior, "status") };
  }
  if (replay) {
    if (!await first(tx, "SELECT 1 FROM quota_window WHERE period=? AND starts_at<=? AND ends_at>?", [input.period, now, now])) {
      throw new DbError("Missing historical quota window for replay");
    }
    await tx.run(`INSERT INTO object_operation
      (id,payload_digest,period,kind,class,key,digest,bytes,recovery,status,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,'unknown',?)`, [id, hash, input.period, input.kind, cls, key, fingerprint, bytes, Number(recovery), now]);
    if (input.kind === "delete") await tx.run("UPDATE stored_object SET state='deleting' WHERE key=? AND state<>'deleted'", [key]);
    return { id, created: true, status: "unknown" };
  }
  const row = await activeQuota(tx, now, input.period);
  const limits = await balance(tx, row);
  if (limits.frozen && !recovery) throw new DbError("Object quota is frozen");
  const used = cls === "A" ? limits.usedA : limits.usedB;
  const limit = num(row, cls === "A" ? "limit_a" : "limit_b");
  const allowance = num(row, cls === "A" ? "recovery_a" : "recovery_b");
  const count = num((await first(tx, "SELECT count(*) AS n FROM object_operation WHERE period=? AND class=? AND recovery=1",
    [input.period, cls]))!, "n");
  if (used >= limit || (recovery ? count >= allowance : used - count >= limit - allowance)) {
    throw new DbError("Object operation allocation exhausted");
  }
  const object = await first(tx, "SELECT * FROM stored_object WHERE key=?", [key]);
  if (writeBytes) {
    if (await first(tx, `SELECT 1 FROM object_operation WHERE key=? AND kind IN ('put','copy')
      AND status IN ('reserved','unknown') AND (digest IS NOT ? OR bytes<>?) LIMIT 1`, [key, fingerprint, bytes])) {
      throw new DbError("Conflicting pending object metadata for the same physical key");
    }
    if (object && (object.digest !== fingerprint || object.bytes !== bytes || object.state === "deleting") ||
      await first(tx, "SELECT 1 FROM object_operation WHERE key=? AND kind='delete' AND status IN ('reserved','unknown')", [key])) {
      throw new DbError("Physical object key is immutable or deleting");
    }
    await assertProspectiveLive(tx, limits, prospective);
    if (object?.state === "ready") return { id, created: false, status: "reusable" };
    if (integer(limits.knownPhysicalBytes + limits.reservedPutBytes + bytes, "physical bytes") > limits.allocatedBytes) {
      throw new DbError("Physical media capacity exceeded");
    }
  }
  if (input.kind === "delete") {
    if (!object || object.state === "deleted" || await first(tx, `SELECT 1 FROM rendition WHERE object_key=?
      UNION SELECT 1 FROM backup_object_pin WHERE object_key=?
      UNION SELECT 1 FROM object_operation WHERE key=? AND kind IN ('put','copy') AND status IN ('reserved','unknown')`, [key, key, key])) {
      throw new DbError("Object has retained references or is missing");
    }
    if (num(object, "created_at") > now - 7 * 86_400_000) throw new DbError("Object GC grace has not elapsed");
    if (object.state !== "deleting") await tx.run("UPDATE stored_object SET state='deleting',gc_generation=gc_generation+1 WHERE key=?", [key]);
  }
  await tx.run(`INSERT INTO object_operation
    (id,payload_digest,period,kind,class,key,digest,bytes,recovery,status,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,'reserved',?)`, [id, hash, input.period, input.kind, cls, key, fingerprint, bytes, Number(recovery), now]);
  return { id, created: true, status: "reserved", at: now, observationAt: limits.measuredAt };
}

export async function authorizeObjectDispatch(tx: Session, now: number, id: string, timeoutMs: number, observationAt: number) {
  const operation = required(await first(tx, "SELECT period,status,recovery FROM object_operation WHERE id=?", [id]),
    "Missing object operation");
  const deadline = integer(now + integer(timeoutMs, "dispatch timeout", 1, 12_000), "dispatch deadline");
  const window = await activeQuota(tx, now, str(operation, "period"));
  const control = await first(tx, "SELECT frozen FROM quota_control WHERE singleton=1");
  if (operation.status !== "reserved" || operation.recovery !== 0 || control?.frozen === 1 ||
      window.measured_at !== observationAt || deadline >= num(window, "valid_until")) throw new DbError("Object dispatch is no longer authorized");
}

export type ObjectSettlement = { kind: "unknown" | "confirmed" | "absent" | "failed" };

export async function settleObject(tx: Session, now: number, id: string, receipt: ObjectSettlement) {
  const row = required(await first(tx, "SELECT * FROM object_operation WHERE id=?", [id]), "Unknown object operation");
  const status = str(row, "status");
  if (!["unknown", "confirmed", "absent", "failed"].includes(receipt.kind)) throw new DbError("Invalid object receipt", 400);
  if (status !== "reserved" && status !== "unknown") {
    if (receipt.kind === "unknown" || status === receipt.kind) return { id, status };
    throw new DbError("Object settlement idempotency conflict");
  }
  const key = str(row, "key");
  const kind = str(row, "kind");
  if ((kind === "put" || kind === "copy") && receipt.kind === "confirmed") {
    const object = await first(tx, "SELECT * FROM stored_object WHERE key=?", [key]);
    if (object && (object.digest !== row.digest || object.bytes !== row.bytes || object.state === "deleting")) {
      throw new DbError("Confirmed object conflicts with physical manifest");
    }
    await tx.run(`INSERT INTO stored_object (key,digest,bytes,state,verified_at,created_at) VALUES (?,?,?,'ready',?,?)
      ON CONFLICT(key) DO UPDATE SET state='ready',verified_at=excluded.verified_at,
      created_at=CASE WHEN stored_object.state='deleted' THEN excluded.created_at ELSE stored_object.created_at END`,
      [key, str(row, "digest"), num(row, "bytes"), now, now]);
    const window = await first(tx, "SELECT * FROM quota_window WHERE starts_at<=? AND ends_at>?", [now, now]);
    if (window) {
      const current = await balance(tx, window);
      await tx.run("UPDATE quota_window SET known_peak_bytes=? WHERE period=?", [current.historicalPeakBytes, current.period]);
    }
  }
  if (kind === "delete" && (receipt.kind === "confirmed" || receipt.kind === "absent")) {
    const retired = await tx.run("UPDATE stored_object SET state='deleted' WHERE key=? AND state='deleting'", [key]);
    if (retired) await tx.run("DELETE FROM public_media_grant WHERE object_key=?", [key]);
  }
  // A failed DELETE may follow an earlier unknown attempt. Keep it charged until absence is confirmed.
  await tx.run("UPDATE object_operation SET status=?,settled_at=?,settlement_digest=? WHERE id=?",
    [receipt.kind, receipt.kind === "unknown" ? null : now, receipt.kind === "unknown" ? null : digest(receipt.kind), id]);
  return { id, status: receipt.kind };
}
