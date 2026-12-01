import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { createMigrator } from "../../lib/db/migrator";
import { createWriter } from "../../lib/db/writer";
import { readAttemptJournal } from "../../lib/db/attempt-journal";
import { createEditorialModel, hash } from "../../worker/editorial/model";
import { createR2Store } from "../../worker/images/r2-store";

it("denies a call that crosses the monthly cap, then journals an ambiguous call and prevents redispatch", async () => {
  const root = mkdtempSync(join(tmpdir(), "dobrovinky-cost-"));
  const at = Date.UTC(2026, 10, 30, 12);
  const target = { kind: "local" as const, filename: join(root, "db.sqlite") };
  const migrator = createMigrator(target);
  try { await migrator.migrate(); } finally { migrator.close(); }
  const writer = createWriter(target, { clock: () => at });
  try {
    const fence = (await writer.claim({ job: "test", owner: "owner", ttlMs: 120_000, dueAt: at }))!;
    const month = "2026-11";
    expect((await writer.getCostBalance(month)).limit).toBe(10_000_000);
    const db = new DatabaseSync(target.filename);
    // Model an existing monthly liability independently from this day's remaining budget.
    db.prepare("INSERT INTO cost_period(period,cap,confirmed) VALUES (?,?,?)").run(month, 10_000_000, 9_999_999);
    let sends = 0;
    const client = createEditorialModel({ writer, apiKey: "fixture", projectId: "proj_fixture", journalPath: join(root, "journal"),
      primary: { model: "fixture", priceVersion: "fixture", expiresAt: at + 100_000, contextTokens: 10_000,
        maxOutputTokens: 100, inputMicroUsdPerMillion: 1_000_000, outputMicroUsdPerMillion: 2_000_000 },
      now: () => at, transport: async () => { sends++; throw new Error("fixture no response"); } });
    const call = { subject: "immutable-story", purpose: "summary" as const, attempt: 0 as const, prompt: {
      schemaName: "summary", schema: {}, instructions: "fixture", input: "{}" } };
    try {
      await expect(client.request(fence, call)).rejects.toThrow("budget");
      expect(sends).toBe(0);
      db.prepare("UPDATE cost_period SET confirmed=0 WHERE period=?").run(month);
    } finally { db.close(); }
    await expect(client.request(fence, call)).rejects.toThrow("fixture no response");
    await expect(client.request(fence, { ...call, prompt: { ...call.prompt, input: "different context" } })).rejects.toThrow();
    expect(sends).toBe(1);
    expect(readAttemptJournal(join(root, "journal"))).toHaveLength(1);
    expect((await writer.getCostBalance(month)).unknown).toBeGreaterThan(0);
  } finally { writer.close(); rmSync(root, { force: true, recursive: true }); }
});

it("uses a signed conditional R2 write and bounds immutable collision verification reads", async () => {
  const bytes = Buffer.from("rendition");
  const digest = hash("rendition");
  const etag = '"' + createHash("md5").update(bytes).digest("hex") + '"';
  const requests: Request[] = [];
  const replies = [new Response(null, { headers: { etag } }), new Response(null, { status: 412 }),
    new Response(bytes, { headers: { "content-length": String(bytes.length) } }),
    new Response(bytes, { headers: { "content-length": "50000" } })];
  const store = createR2Store({ account: "a".repeat(32), bucket: "media", accessKeyId: "fixture", secretAccessKey: "fixture",
    transport: async input => { requests.push(input as Request); return replies.shift()!; } });
  const put = { key: "media/" + digest + ".webp", digest, data: bytes, signal: new AbortController().signal };
  expect(await store.create(put)).toEqual({ kind: "created", digest, bytes: bytes.length });
  expect(await store.create(put)).toEqual({ kind: "exists" });
  expect(await store.read({ ...put, limit: 32 })).toEqual(bytes);
  await expect(store.read({ ...put, limit: 32 })).rejects.toThrow();
  for (const request of requests) expect(request.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 /);
  expect(requests[0].headers.get("if-none-match")).toBe("*");
  expect(requests[0].headers.get("content-md5")).toBe(createHash("md5").update(bytes).digest("base64"));
  await expect(store.create({ ...put, key: "other/" + digest + ".webp" })).rejects.toThrow();
  expect(requests).toHaveLength(4);
});

it.each([
  { name: "UTC billing day", at: Date.UTC(2026, 10, 30, 23, 59, 40), delay: 21_000 },
  { name: "worker lease", at: Date.UTC(2026, 10, 30, 12), delay: 180_001 },
])("rechecks the $name after journal persistence and before dispatch", async ({ at, delay }) => {
  const root = mkdtempSync(join(tmpdir(), "dobrovinky-boundary-"));
  const target = { kind: "local" as const, filename: join(root, "db.sqlite") };
  const migrator = createMigrator(target);
  try { await migrator.migrate(); } finally { migrator.close(); }
  let now = at;
  const writer = createWriter(target, { clock: () => now });
  try {
    const fence = (await writer.claim({ job: "test", owner: "owner", ttlMs: 120_000, dueAt: at }))!;
    const slow = { ...writer, reserveEditorialUsage: async (...args: Parameters<typeof writer.reserveEditorialUsage>) => {
      const result = await writer.reserveEditorialUsage(...args);
      now += delay;
      return result;
    } };
    let sends = 0;
    const client = createEditorialModel({ writer: slow, apiKey: "fixture", projectId: "proj_fixture", journalPath: join(root, "journal"),
      primary: { model: "fixture", priceVersion: "fixture", expiresAt: at + 360_000, contextTokens: 10_000,
        maxOutputTokens: 100, inputMicroUsdPerMillion: 100, outputMicroUsdPerMillion: 100 },
      now: () => now, transport: async () => { sends++; throw new Error("unreachable"); } });
    await expect(client.request(fence, { purpose: "full", subject: "fixture", attempt: 0,
      prompt: { schemaName: "check", schema: {}, instructions: "fixture", input: "{}" } })).rejects.toThrow();
    expect(sends).toBe(0);
    const liability = await writer.getCostBalance("2026-11");
    expect(liability.reserved).toBeGreaterThan(0);
    expect(liability.confirmed).toBe(0);
    expect((await writer.getCostBalance("2026-12")).confirmed).toBe(0);
  } finally { writer.close(); rmSync(root, { force: true, recursive: true }); }
});

it("declines a long edition request whose deadline crosses the billing day", async () => {
  const at = Date.UTC(2026, 11, 1, 23, 59, 10);
  const root = mkdtempSync(join(tmpdir(), "dobrovinky-edition-window-"));
  const target = { kind: "local" as const, filename: join(root, "db.sqlite") };
  const migrator = createMigrator(target);
  try { await migrator.migrate(); } finally { migrator.close(); }
  const writer = createWriter(target, { clock: () => at });
  let dispatches = 0;
  try {
    const client = createEditorialModel({ writer, apiKey: "fixture", projectId: "proj_fixture", journalPath: "unused",
      primary: { model: "fixture", priceVersion: "fixture", expiresAt: at + 180_000, contextTokens: 10_000,
        maxOutputTokens: 100, inputMicroUsdPerMillion: 100, outputMicroUsdPerMillion: 100 },
      now: () => at, transport: async () => { dispatches++; throw new Error("unexpected dispatch"); } });
    const fence = (await writer.claim({ job: "review", owner: "fixture", ttlMs: 180_000, dueAt: at }))!;
    for (const purpose of ["translation", "fidelity"] as const) {
      await expect(client.request(fence, { purpose, subject: "story", attempt: 0,
        prompt: { schemaName: "check", schema: {}, instructions: "fixture", input: "{}" } }))
        .rejects.toThrow("billing window");
    }
    expect(dispatches).toBe(0);
  } finally { writer.close(); rmSync(root, { force: true, recursive: true }); }
});
