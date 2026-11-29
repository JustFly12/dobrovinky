import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createMigrator } from "../../lib/db/migrator";
import { createReader } from "../../lib/db/reader";
import { createWriter } from "../../lib/db/writer";
import { createRefreshRequest, verifyRefreshRequest } from "../../lib/feed/refresh";
import { createRefreshDelivery } from "../../worker/publication/refresh";

const at = Date.UTC(2026, 10, 29, 12);
const key = Buffer.alloc(32, 61);
const url = "https://reader.example.org/api/internal/refresh";
const identity = { id: "6b025065-22cd-473a-9e03-a03738ce6b46", incarnation: "1".repeat(32), revision: 1 };

it("binds refresh authentication to the raw bounded body, method, path and timestamp", async () => {
  const request = createRefreshRequest(url, identity, key, at);
  const body = await request.clone().text();
  expect(await verifyRefreshRequest(request.clone(), key, at)).toEqual({
    incarnation: identity.incarnation, revision: 1, eventId: identity.id, timestamp: at,
  });
  expect(Object.keys(JSON.parse(body)).sort()).toEqual(["eventId", "incarnation", "revision", "timestamp"]);
  await expect(verifyRefreshRequest(request.clone(), key, at + 300_001)).rejects.toMatchObject({ status: 401 });
  await expect(verifyRefreshRequest(request.clone(), Buffer.alloc(32, 62), at)).rejects.toMatchObject({ status: 401 });
  const made = (address: string, payload: string, method = "POST") =>
    new Request(address, { method, headers: request.headers, body: payload });
  await expect(verifyRefreshRequest(made(url, body, "PUT"), key, at)).rejects.toMatchObject({ status: 405 });
  await expect(verifyRefreshRequest(made(url + "/wrong", body), key, at)).rejects.toMatchObject({ status: 400 });
  await expect(verifyRefreshRequest(made(url, body + " "), key, at)).rejects.toMatchObject({ status: 401 });
  await expect(verifyRefreshRequest(made(url, " ".repeat(1025)), key, at)).rejects.toMatchObject({ status: 413 });
  expect(() => createRefreshRequest(url + "?next=https://example.org", identity, key, at)).toThrow();
});

it("retries an unacknowledged event with the same identity and fresh signature without repeating publication", async () => {
  let now = at;
  const clock = () => now;
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-refresh-"));
  const target = { kind: "local" as const, filename: join(dir, "refresh.sqlite") };
  const migrator = createMigrator(target, clock);
  await migrator.migrate();
  migrator.close();
  const writer = createWriter(target, { clock });
  const reader = createReader(target);
  try {
    const fence = (await writer.claim({ job: "release", owner: "test", dueAt: at, ttlMs: 600_000 }))!;
    await writer.featureHour(fence, at);
    const event = (await writer.listRefresh(now))[0];
    const received: number[] = [];
    const delivery = createRefreshDelivery({ writer, endpoint: url, key, clock, send: async request => {
      expect(request.redirect).toEqual("error");
      const message = await verifyRefreshRequest(request, key, now);
      expect(message.eventId).toBe(event.id);
      expect(await reader.getChange(message.eventId)).toMatchObject({ revision: message.revision, incarnation: message.incarnation });
      received.push(message.timestamp);
      if (received.length === 1) throw new Error("reply lost");
      return new Response(null, { status: 204 });
    } });
    expect(await delivery(fence)).toEqual({ acknowledged: 0, deferred: 1, nextRetryAt: at + 15_000 });
    expect(await delivery(fence)).toEqual({ acknowledged: 0, deferred: 0, nextRetryAt: at + 15_000 });
    expect(await writer.listRefresh(now + 15_000)).toMatchObject([{ id: event.id, attempts: 1 }]);
    now += 15_000;
    expect(await delivery(fence)).toEqual({ acknowledged: 1, deferred: 0 });
    expect(received).toEqual([at, now]);
    expect(await writer.listRefresh(now + 600_000)).toEqual([]);
    expect((await reader.getState()).revision).toBe(event.revision);
    await expect(delivery({ ...fence, token: 99 })).rejects.toThrow(/fence/i);
  } finally {
    reader.close();
    writer.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
