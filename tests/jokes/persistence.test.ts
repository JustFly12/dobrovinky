import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vitest";
import { connect } from "../../lib/db/connection";
import { createMigrator } from "../../lib/db/migrator";
import { createReader } from "../../lib/db/reader";
import { createWriter } from "../../lib/db/writer";
import type { ObservedJokeInput, ReviewInput, SourceInput } from "../../lib/db/types";
import { sha256 } from "../../lib/jokes/identity";
import { createChangedRotation, JOKE_BUCKET_MS, jokesForSlots } from "../../lib/jokes/rotation";
import { createIngestion } from "../../worker/ingestion/cycle";
import { collectJokePage, importCachedJokePage, jokeSources, seedJokeSources } from "../../worker/jokes/collection";

const dirs: string[] = [];
const bucket = 10_000;
const target = () => {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-jokes-"));
  dirs.push(dir);
  return { kind: "local" as const, filename: join(dir, "test.sqlite") };
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const source = (id: string): SourceInput => ({
  id, kind: "joke", adapterKey: "synthetic", adapterVersion: "test", url: "https://example.org/fixtures",
  attribution: "Fixture", language: "cs", enabled: true, revision: 1,
});
const observation = (id: string, text = `Záznam ${id}.`, sourceId = "synthetic"): ObservedJokeInput => ({
  id, sourceId, itemKey: id, label: "Fixture", text,
  attributionUrl: "https://example.org/fixtures/" + id, provenance: "Synthetic non-humor structure",
});
const review = (id: string): ReviewInput => ({
  id: "review-" + id, model: "offline-test", rubricVersion: "offline-test", promptVersion: "offline-test",
  schemaVersion: 1, attempt: 0, stress: 0, interest: 1, credibility: 1, novelty: 1, confidence: 1,
  flags: [], tags: [], reasons: ["Synthetic offline approval"], rawDecision: "pass", decision: "pass",
});

async function fixture() {
  const db = target();
  let now = bucket * JOKE_BUCKET_MS;
  const clock = () => now;
  const migrate = createMigrator(db, clock);
  try { await migrate.migrate(); } finally { migrate.close(); }
  const writer = createWriter(db, { clock });
  const reader = createReader(db);
  const fence = (await writer.claim({ job: "synthetic-jokes", owner: "offline-test", dueAt: now, ttlMs: 86_400_000 }))!;
  const approve = (input: ObservedJokeInput) => writer.reviewJoke(fence, input.id, sha256(input.text), review(input.id));
  return { db, writer, reader, fence, approve, at: (value: number) => { now = Math.round(value * JOKE_BUCKET_MS); }, clock,
    close: () => { reader.close(); writer.close(); } };
}

it("imports cached observations while routes stay disabled and editorial approval is pending", async () => {
  const f = await fixture();
  try {
    await seedJokeSources(f.writer);
    await expect(collectJokePage(f.writer, f.fence, "yin", "https://vtipy.yin.cz/pro-deti/"))
      .rejects.toThrow(/disabled/);
    const page = { adapter: "yin" as const, url: "https://vtipy.yin.cz/pro-deti/", body: Buffer.from('<div class="vt">Zaznam jedna.</div>') };
    const result = await importCachedJokePage(f.writer, f.fence, page);
    expect(result).toMatchObject([{ disposition: "candidate", fitReason: "fits", created: true }]);
    expect(await importCachedJokePage(f.writer, f.fence, page)).toMatchObject([{ id: result[0].id, created: false }]);
    expect(await f.writer.getJokeSource("jokes-yin")).toBeNull();
    expect(await f.writer.listApprovedJokes()).toEqual([]);
    expect(await f.reader.jokesForPage(bucket, undefined, [0, 1])).toMatchObject({ revision: null, jokes: [null, null] });
    const offline = new DatabaseSync(f.db.filename, { readOnly: true });
    try {
      expect(offline.prepare("SELECT count(*) AS enabled FROM source WHERE enabled=1").get()).toEqual({ enabled: 0 });
      const record = offline.prepare("SELECT text,provenance FROM joke_observation").get();
      expect(record?.text).toBe("Zaznam jedna.");
      expect(JSON.parse(String(record?.provenance))).toEqual({
        adapter: "joke-html-v2", mode: "cached", pageUrl: page.url, listingUrl: null, externalId: null,
        ordinal: 1, captureDigest: sha256(page.body),
      });
    } finally { offline.close(); }
    await f.writer.withdraw(f.fence, { requestId: "disable-yin", actor: "offline", targetKind: "source", targetId: "jokes-yin", reason: "test" });
    await expect(importCachedJokePage(f.writer, f.fence, page)).rejects.toThrow(/disabled/);
  } finally { f.close(); }
});

it("keeps an enabled joke route out of the news ingestion tick and preserves its poll state", async () => {
  const f = await fixture();
  try {
    await seedJokeSources(f.writer);
    const route = jokeSources.find(config => config.id === "jokes-yin")!;
    await f.writer.putSource({ ...route, revision: route.revision + 1, enabled: true });
    expect(await f.writer.getJokeSource(route.id)).toMatchObject({ enabled: true, kind: "joke" });
    const before = await f.writer.getPollState(route.id);
    let dispatches = 0;
    const tick = createIngestion({ writer: f.writer, clock: { now: () => bucket * JOKE_BUCKET_MS, sleep: async () => {} },
      resolve: async () => ["8.8.8.8"],
      dispatch: async () => { dispatches++; throw new Error("Unexpected dispatch"); } });
    expect(await tick.tick()).toMatchObject({ polled: 0, pollFailures: 0 });
    expect(dispatches).toBe(0);
    expect(await f.writer.getPollState(route.id)).toEqual(before);
  } finally { f.close(); }
});

const yinUrl = "https://vtipy.yin.cz/pro-deti/";
const yinOrigin = new URL(yinUrl).origin;
async function enableYin(f: Awaited<ReturnType<typeof fixture>>) {
  await seedJokeSources(f.writer);
  const route = jokeSources.find(config => config.id === "jokes-yin")!;
  await f.writer.putSource({ ...route, enabled: true, revision: route.revision + 1 });
  await f.writer.beginIngestionRequest(f.fence, yinOrigin, 3000);
  await f.writer.cacheIngestionRobots(f.fence, yinOrigin, "User-agent: *\nAllow: /");
}
const mockDns = async () => ["8.8.8.8"];
async function* emptyBody() { /* HTTP failures and terminal fixture responses have no body. */ }

it("admits at most one concurrent joke top-up per origin across writer handles", async () => {
  const f = await fixture();
  let unlock!: () => void;
  const blocked = new Promise<void>(resolve => { unlock = resolve; });
  let notifyStarted!: () => void;
  const started = new Promise<void>(resolve => { notifyStarted = resolve; });
  const other = createWriter(f.db, { clock: f.clock });
  let first: Promise<unknown> | undefined;
  try {
    await enableYin(f);
    f.at(bucket + 0.01);
    let dispatches = 0;
    const transport = {
      resolve: mockDns,
      dispatch: async () => {
        if (++dispatches === 1) { notifyStarted(); await blocked; }
        return { status: 200, headers: { "content-type": "text/html" }, body: emptyBody() };
      },
    };
    const clock = { now: f.clock, sleep: async () => { throw new Error("Unexpected pacing wait"); } };
    first = collectJokePage(f.writer, f.fence, "yin", yinUrl, clock, transport);
    await started;
    f.at(bucket + 0.02);
    const overlap = collectJokePage(other, f.fence, "yin", yinUrl, clock, transport);
    await expect(overlap).rejects.toMatchObject({ reason: "origin-busy" });
    expect(dispatches).toBe(1);
  } finally { unlock(); await first; other.close(); f.close(); }
});

it("caps concurrent top-up admissions globally and replaces expired admissions without stale authority", async () => {
  const f = await fixture();
  try {
    await enableYin(f);
    const other = createWriter(f.db, { clock: f.clock });
    try {
      const short = (await f.writer.claim({ job: "short-top-up", owner: "fixture", dueAt: f.clock(), ttlMs: 1000 }))!;
      expect(await f.writer.acquireJokeFetch(short, yinOrigin, "abandoned-yin")).toBeNull();
      expect(await other.acquireJokeFetch(f.fence, "https://www.alik.cz", "other-origin")).toBeNull();
      expect(await other.acquireJokeFetch(f.fence, "https://csvd.cz", "third-origin")).toMatchObject({ reason: "gateway-busy" });
      f.at(bucket + 0.02);
      await expect(f.writer.acquireJokeFetch(short, "https://bestvtip.cz", "stale")).rejects.toThrow(/fence/i);
      f.at(bucket + 0.5);
      expect(await other.acquireJokeFetch(f.fence, yinOrigin, "replacement-yin")).toBeNull();
      await f.writer.releaseJokeFetch(f.fence, yinOrigin, "abandoned-yin");
      const request = { sourceId: "jokes-yin", revision: 3, jokeAdmissionId: "abandoned-yin" };
      await expect(f.writer.beginIngestionRequest(f.fence, yinOrigin, 3000, request)).rejects.toThrow(/admission/);
      expect(await other.beginIngestionRequest(f.fence, yinOrigin, 3000,
        { ...request, jokeAdmissionId: "replacement-yin" })).toBeNull();
      await other.releaseJokeFetch(f.fence, yinOrigin, "replacement-yin");
    } finally { other.close(); }
  } finally { f.close(); }
});

it("persists backoff for ordinary HTTP failure across top-up writer restart", async () => {
  const f = await fixture();
  const restarted = createWriter(f.db, { clock: f.clock });
  try {
    await enableYin(f);
    f.at(bucket + 0.01);
    let dispatches = 0;
    const transport = {
      resolve: mockDns,
      dispatch: async () => {
        dispatches++;
        return { status: 500, headers: { "retry-after": "1200" }, body: emptyBody() };
      },
    };
    const clock = { now: f.clock, sleep: async () => { throw new Error("Unexpected pacing wait"); } };
    await expect(collectJokePage(f.writer, f.fence, "yin", yinUrl, clock, transport)).rejects.toMatchObject({ reason: "http-500" });
    const retryAt = f.clock() + 1_200_000;
    expect(await restarted.getIngestionOrigin(yinOrigin)).toMatchObject({ retryAt, failures: 1 });
    f.at(bucket + 0.02);
    await expect(collectJokePage(restarted, f.fence, "yin", yinUrl, clock, transport))
      .rejects.toMatchObject({ reason: "origin-backoff", retryAt });
    expect(dispatches).toBe(1);
  } finally { restarted.close(); f.close(); }
});

it("deduplicates exact, canonical and very near observations while retaining evidence and fit/approval separation", async () => {
  const f = await fixture();
  try {
    await f.writer.putSource(source("synthetic"));
    const text = "Na konci dlouhé cesty stojí vysoký dům a pod ním čeká nový vlak spolu se dvěma prázdnými vozy.";
    const exact = observation("exact", text);
    const bad = observation("bad", text.replace(" cesty", "\ncesty"));
    const near = observation("near", text.replace("nový", "starý"));
    const canonical = observation("canonical", text.toUpperCase().replaceAll(",", "").slice(0, -1));
    const original = observation("original", text);
    const ingest = (input: ObservedJokeInput) => f.writer.ingestJoke(f.fence, input);
    expect(await ingest(bad)).toMatchObject({ disposition: "rejected", fitReason: "malformed-whitespace" });
    expect(await ingest(original)).toMatchObject({ disposition: "candidate", fitReason: "fits" });
    expect(await ingest(exact)).toMatchObject({ id: original.id, disposition: "exact-duplicate" });
    expect(await ingest(canonical)).toMatchObject({ id: original.id, disposition: "canonical-duplicate" });
    expect(await ingest(near)).toMatchObject({ id: original.id, disposition: "near-duplicate" });
    // Listing ordinals can shift, so a new text and capture at the same observation address is not discarded.
    const changed = { ...observation("changed"), itemKey: original.itemKey };
    expect(await ingest(changed)).toMatchObject({ id: changed.id, disposition: "candidate" });
    const request = { jokeIds: [original.id], activationBucket: bucket, seed: "offline" };
    await expect(f.writer.buildJokePool(f.fence, request)).rejects.toThrow(/approved/);
    await expect(f.approve(bad)).rejects.toThrow(/incomplete/);
    await f.approve(original);
    expect(await f.writer.buildJokePool(f.fence, request)).toEqual({ revision: 1, activationBucket: bucket });
    const state = await f.reader.getState();
    expect(await f.writer.buildJokePool(f.fence, request)).toEqual({ revision: 1, activationBucket: bucket });
    expect(await f.reader.getState()).toEqual(state);
    expect(await f.reader.jokesForPage(bucket, 1, [1, 0], state)).toMatchObject({
      revision: 1, jokes: [null, { text: original.text, attributionUrl: original.attributionUrl }],
    });
    const db = new DatabaseSync(f.db.filename, { readOnly: true });
    try {
      expect(db.prepare("SELECT text,fit_reason,disposition FROM joke_observation WHERE item_key=?").get("near"))
        .toEqual({ text: near.text, fit_reason: "fits", disposition: "near-duplicate" });
      expect(db.prepare("SELECT text,reason FROM joke WHERE id=?").get("bad")).toEqual({ text: bad.text, reason: "malformed-whitespace" });
    } finally { db.close(); }
  } finally { f.close(); }
});

it("serves a week of 300 synthetic opaque IDs without repeats before a full traversal and without writes", async () => {
  const f = await fixture();
  try {
    await f.writer.putSource(source("synthetic"));
    const inputs = Array.from({ length: 300 }, (_, index) => observation(`fixture-${String(index).padStart(3, "0")}`));
    await f.writer.ingestJokePage(f.fence, inputs, "live");
    for (const input of inputs) await f.approve(input);
    const ids = inputs.map(input => input.id);
    await f.writer.buildJokePool(f.fence, { activationBucket: bucket, seed: "week", jokeIds: ids });
    // Alter order and seed at the next boundary, forcing queue materialization while preserving all 300 IDs.
    await f.writer.buildJokePool(f.fence, { activationBucket: bucket + 1008, seed: "week-queue", jokeIds: [...ids].reverse() });
    const monitor = new DatabaseSync(f.db.filename, { readOnly: true });
    try {
      const initialDataVersion = monitor.prepare("PRAGMA data_version").get();
      const state = await f.reader.getState();
      let previous: string[] = [];
      for (const revision of [1, 2]) {
        const first = new Map<string, number>();
        for (let delta = 0; delta < 1008; delta++) {
          const { jokes } = await f.reader.jokesForPage(bucket + (revision - 1) * 1008 + delta, revision, [0, 1], state);
          const current = jokes.map(joke => joke!.id);
          expect(new Set(current).size).toBe(2);
          expect(current.some(id => previous.includes(id))).toBe(false);
          previous = current;
          for (const [slot, id] of current.entries()) {
            const index = delta * 2 + slot;
            if (first.has(id)) expect(index - first.get(id)!).toBe(300);
            first.set(id, index);
          }
        }
        expect(first.size).toBe(300);
      }
      expect(monitor.prepare("PRAGMA data_version").get()).toEqual(initialDataVersion);
      expect(await f.reader.getState()).toEqual(state);
      const readonly = connect(f.db, "reader");
      try {
        await expect(readonly.write(tx => tx.run("DELETE FROM public_joke_bucket"))).rejects.toThrow(/read-only/i);
        await expect(readonly.read(tx => tx.run("DELETE FROM public_joke_bucket"))).rejects.toThrow(/readonly/i);
      } finally { readonly.close(); }
    } finally { monitor.close(); }
  } finally { f.close(); }
});

it("pins absence and old buckets, carries earlier membership history, and suppresses withdrawals immediately", async () => {
  const f = await fixture();
  try {
    await f.writer.putSource(source("synthetic"));
    await f.writer.putSource(source("removed"));
    const inputs = [observation("a", undefined, "removed"), observation("b"), observation("c"), observation("d")];
    for (const item of inputs) { await f.writer.ingestJoke(f.fence, item); await f.approve(item); }
    await f.writer.buildJokePool(f.fence, { activationBucket: bucket, seed: "start", jokeIds: ["a"] });
    expect(await f.reader.jokesForPage(bucket, null, [0])).toMatchObject({ revision: null, jokes: [null] });
    await expect(f.reader.jokesForPage(bucket, 5, [0])).rejects.toMatchObject({ status: 409 });
    expect(await f.reader.jokesForPage(bucket, 1, [0, 1])).toMatchObject({ jokes: [{ id: "a" }, null] });
    await f.writer.buildJokePool(f.fence, { activationBucket: bucket + 1, seed: "middle", jokeIds: ["b"] });
    f.at(bucket + 1);
    await f.writer.buildJokePool(f.fence, { activationBucket: bucket + 2, seed: "end", jokeIds: ["a", "b", "c", "d"] });
    const state = await f.reader.getState();
    const expected = createChangedRotation({ ids: ["a", "b", "c", "d"], revision: "3", seed: "end",
      activationBucket: bucket + 2, previousBucket: ["b"], previousAppearances: { a: bucket, b: bucket + 1 } });
    for (let delta = 0; delta < 8; delta++) {
      const resolved = await f.reader.jokesForPage(bucket + 2 + delta, 3, [0, 1], state);
      expect(resolved.jokes.map(joke => joke?.id ?? null)).toEqual(jokesForSlots(expected, bucket + 2 + delta, [0, 1]));
    }
    await f.writer.withdraw(f.fence, { requestId: "source-off-test", actor: "offline", targetKind: "source", targetId: "removed", reason: "test" });
    await expect(f.reader.jokesForPage(bucket, 1, [0], state)).rejects.toMatchObject({ status: 409 });
    expect(await f.reader.jokesForPage(bucket, 1, [0, 1])).toMatchObject({ revision: 1, jokes: [null, null] });
    expect(await f.reader.jokesForPage(bucket + 3, undefined, [0, 1])).toMatchObject({ revision: 4 });
    expect(await f.reader.getJokePool(bucket + 3)).toMatchObject({
      revision: 4, members: [{ id: "b" }, { id: "c" }, { id: "d" }],
    });
  } finally { f.close(); }
});

it("rejects a revision pin outside its active interval but honors the same revision at its original bucket", async () => {
  const f = await fixture();
  try {
    await f.writer.buildJokePool(f.fence, { activationBucket: bucket, seed: "first", jokeIds: [] });
    await f.writer.buildJokePool(f.fence, { activationBucket: bucket + 10, seed: "second", jokeIds: [] });
    expect(await f.reader.jokesForPage(bucket + 9, 1, [0])).toMatchObject({ revision: 1, jokes: [null] });
    expect(await f.reader.jokesForPage(bucket + 10, undefined, [0])).toMatchObject({ revision: 2, jokes: [null] });
    await expect(f.reader.jokesForPage(bucket + 10, 1, [0])).rejects.toMatchObject({ status: 409 });
    await expect(f.reader.jokesForPage(bucket + 9, 2, [0])).rejects.toMatchObject({ status: 409 });
  } finally { f.close(); }
});

it("rebuilds at the immediate boundary after source-off and rechecks later planned membership transitions", async () => {
  const f = await fixture();
  try {
    await f.writer.putSource(source("synthetic"));
    await f.writer.putSource(source("removed"));
    const inputs = [observation("a", undefined, "removed"), ...["b", "c", "d", "e"].map(id => observation(id))];
    for (const item of inputs) { await f.writer.ingestJoke(f.fence, item); await f.approve(item); }
    await f.writer.buildJokePool(f.fence, { activationBucket: bucket, seed: "current", jokeIds: ["a", "b", "c", "d"] });
    await f.writer.buildJokePool(f.fence, { activationBucket: bucket + 10, seed: "future", jokeIds: ["d", "a", "e", "c"] });
    const state = await f.reader.getState();
    await f.writer.withdraw(f.fence, { requestId: "off-before-plan", actor: "offline", targetKind: "source", targetId: "removed", reason: "test" });
    await expect(f.reader.jokesForPage(bucket, 1, [0], state)).rejects.toMatchObject({ status: 409 });
    expect(await f.reader.getJokePool(bucket + 1)).toMatchObject({ activationBucket: bucket + 1, members: [{ id: "b" }, { id: "c" }, { id: "d" }] });
    expect(await f.reader.getJokePool(bucket + 10)).toMatchObject({ activationBucket: bucket + 10, members: [{ id: "d" }, { id: "e" }, { id: "c" }] });
    await expect(f.reader.jokesForPage(bucket + 10, 2, [0, 1])).rejects.toMatchObject({ status: 409 });
    let prev: string[] = [];
    for (let at = bucket; at < bucket + 20; at++) {
      const page = await f.reader.jokesForPage(at, undefined, [0, 1]);
      const current = page.jokes.flatMap(joke => joke ? [joke.id] : []);
      expect(current).not.toContain("a");
      expect(current.some(id => prev.includes(id))).toBe(false);
      prev = current;
    }
  } finally { f.close(); }
});

it("preserves a next-boundary plan's surviving membership and archives its original checkpoint", async () => {
  const f = await fixture();
  try {
    await f.writer.putSource(source("synthetic"));
    await f.writer.putSource(source("removed"));
    const inputs = [observation("a", undefined, "removed"), ...["b", "c", "d"].map(id => observation(id))];
    for (const item of inputs) { await f.writer.ingestJoke(f.fence, item); await f.approve(item); }
    await f.writer.buildJokePool(f.fence, { activationBucket: bucket, seed: "active-seed", jokeIds: ["a", "b", "c"] });
    await f.writer.buildJokePool(f.fence, { activationBucket: bucket + 1, seed: "future-seed", jokeIds: ["a", "d"] });
    const inspect = new DatabaseSync(f.db.filename, { readOnly: true });
    try {
      const privatePlan = inspect.prepare("SELECT * FROM joke_sequence WHERE revision=?");
      const active = privatePlan.get(1);
      const pending = privatePlan.get(2);
      await f.writer.withdraw(f.fence, { requestId: "off-at-plan", actor: "offline", targetKind: "source", targetId: "removed", reason: "test" });
      expect(await f.reader.getJokePool(bucket)).toMatchObject({ revision: 1, members: [{ id: "b" }, { id: "c" }] });
      expect(await f.reader.getJokePool(bucket + 1)).toMatchObject({ revision: 3, members: [{ id: "d" }] });
      expect(privatePlan.get(1)).toEqual(active);
      expect(inspect.prepare("SELECT revision,seed,checkpoint,membership FROM joke_plan_archive").get()).toMatchObject({
        ...pending, membership: JSON.stringify([{ id: "a", ordinal: 0 }, { id: "d", ordinal: 1 }]),
      });
      expect(privatePlan.get(3)?.seed).toBe("future-seed");
      expect(inspect.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally { inspect.close(); }
  } finally { f.close(); }
});

it("keeps an explicit legacy fit failure private even when the current validator accepts the text", async () => {
  const f = await fixture();
  try {
    await f.writer.putSource(source("synthetic"));
    const input = observation("legacy", "Záznam z rozhraní.");
    await f.writer.putJoke(f.fence, { ...input, digest: sha256(input.text), canonicalDigest: sha256("legacy"),
      similaritySignature: "legacy", fitRulesVersion: "1", fit: "fail" });
    await expect(f.approve(input)).rejects.toThrow(/incomplete/);
    expect(await f.writer.listApprovedJokes()).toEqual([]);
  } finally { f.close(); }
});

it("upgrades real v4 rows through a reopened v5 file and preserves private membership", async () => {
  const db = target();
  const clock = () => bucket * JOKE_BUCKET_MS;
  const migrator = createMigrator(db, clock);
  try {
    expect(await migrator.migrate(4)).toMatchObject({ to: 4 });
    const writer = createWriter(db, { clock });
    try {
      await writer.putSource(source("synthetic"));
      await writer.putSource(source("removed"));
    } finally { writer.close(); }
    const legacy = new DatabaseSync(db.filename);
    try {
      const insert = legacy.prepare(`INSERT INTO joke
        (id,source_id,item_key,attribution_url,label,text,digest,canonical_digest,similarity_signature,provenance,fit_rules_version,fit,state)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,'pass',?)`);
      for (const [id, kind, state] of [["kept", "synthetic", "approved"], ["gone", "removed", "withdrawn"]]) {
        const input = observation(id);
        insert.run(id, kind, id, input.attributionUrl, input.label, input.text, sha256(input.text), sha256(id), "legacy", "legacy", "1", state);
      }
      legacy.exec(`INSERT INTO joke_pool VALUES (1,${bucket},'["legacy-private-checkpoint"]','legacy');
        INSERT INTO public_joke_pool_state SELECT * FROM joke_pool;
        INSERT INTO joke_member VALUES (1,'kept',4),(1,'gone',7);
        INSERT INTO public_joke_pool SELECT 1,m.ordinal,j.id,j.text,j.label,j.attribution_url FROM joke j JOIN joke_member m ON m.joke_id=j.id;
        UPDATE source SET enabled=0 WHERE id='removed';`);
      expect(await migrator.migrate(5)).toEqual({ from: 4, to: 5, applied: [5] });
      const prepared = legacy.prepare("SELECT * FROM joke_sequence").all();
      const reopened = createMigrator(db, clock);
      try {
        expect(await reopened.migrate()).toEqual({ from: 5, to: 6, applied: [6] });
      } finally { reopened.close(); }
      expect(legacy.prepare("SELECT * FROM joke_sequence").all()).toEqual(prepared);
      expect(legacy.prepare("SELECT joke_id FROM joke_member ORDER BY ordinal").all()).toEqual([{ joke_id: "kept" }, { joke_id: "gone" }]);
      expect(legacy.prepare("SELECT checkpoint FROM joke_pool").get()).toEqual({ checkpoint: '["legacy-private-checkpoint"]' });
      expect(legacy.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
      const reader = createReader(db);
      try {
        const slots = await reader.jokesForPage(bucket, 1, [0, 1]);
        expect(slots.jokes.flatMap(joke => joke ? [joke.id] : [])).toEqual(["kept"]);
        expect(await reader.getJokePool(bucket, 1)).toMatchObject({ checkpoint: [], members: [{ id: "kept" }] });
        expect((await reader.getState()).visibilityEpoch).toBe(1);
      } finally { reader.close(); }
    } finally { legacy.close(); }
  } finally { migrator.close(); }
});
