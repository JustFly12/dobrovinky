import { createHash } from "node:crypto";
import sharp from "sharp";
import { expect, test, vi } from "vitest";
import { admitPublicOrigin, createMediaHandler } from "../../lib/images/delivery";

const day = 86_400_000;
const start = Date.UTC(2026, 0, 1);
const bytes = await sharp({ create: { width: 10, height: 10, channels: 3, background: "#42a060" } }).webp().toBuffer();
const digest = createHash("sha256").update(bytes).digest("hex");
const path = "/" + digest + "/thumb.webp";

test("counts partial UTC days and remaining worker allowance", () => {
  const input = { activeAt: start + 1, expiresAt: start + 31 * day + 1, remainingWorkerB: 100_000 };
  expect(admitPublicOrigin({ ...input, netRemainingClassB: 3_299_999 })).toBeNull();
  expect(admitPublicOrigin({ ...input, netRemainingClassB: 3_300_000 })).not.toBeNull();
  expect(admitPublicOrigin({ ...input, expiresAt: start, netRemainingClassB: 3_300_000 })).toBeNull();
});

test("canonical delivery ignores caller origin and headers, and bounds each miss to one read", async () => {
  const origin = vi.fn(async ({ method }: { method: "GET" | "HEAD" }) => ({ bytes: bytes.length, body: method === "GET" ? bytes : undefined }));
  const cache = new Map<string, Response>();
  let now = start;
  const handle = createMediaHandler({
    clock: () => now,
    admission: admitPublicOrigin({ activeAt: start, expiresAt: start + day, remainingWorkerB: 20, netRemainingClassB: 100_020 }),
    origin, cache: { async get(key) { return cache.get(key)?.clone(); }, async put(key, value) { cache.set(key, value); } },
  });
  const request = (url: string, init?: RequestInit) => new Request("https://media.example" + url, init);
  expect((await handle(request("/robots.txt"))).status).toBe(200);
  expect((await handle(request(path + "?url=https://other.example"))).status).toBe(404);
  expect((await handle(request(path.replace("thumb", "THUMB")))).status).toBe(404);
  expect((await handle(request(path, { method: "POST" }))).status).toBe(405);
  expect(origin).toHaveBeenCalledTimes(0);

  const eligible = request(path, { headers: { Range: "bytes=0-1", Authorization: "x", "X-Forwarded-Host": "other.example" } });
  const first = await handle(eligible);
  expect(Buffer.from(await first.arrayBuffer())).toEqual(bytes);
  expect(first.headers.get("x-robots-tag")).toMatch(/noindex/);
  expect(origin).toHaveBeenCalledExactlyOnceWith({ digest, role: "thumb", method: "GET", signal: expect.any(AbortSignal) });
  expect((await handle(request(path, { method: "HEAD" }))).body).toBeNull();
  expect(origin).toHaveBeenCalledTimes(1);

  origin.mockRejectedValueOnce(new Error("do not leak origin data"));
  const error = await handle(request(path.replace("thumb", "portrait")));
  expect(error.status).toBe(502);
  expect(await error.text()).not.toContain("origin data");
  expect(origin).toHaveBeenCalledTimes(2);
  const head = await handle(request(path.replace("thumb", "small-wide"), { method: "HEAD" }));
  expect([head.status, head.body, head.headers.get("content-length")]).toEqual([200, null, String(bytes.length)]);
  expect(origin).toHaveBeenLastCalledWith({ digest, role: "small-wide", method: "HEAD", signal: expect.any(AbortSignal) });
  now += day;
  expect((await handle(request(path.replace("thumb", "article-lead")))).status).toBe(503);
  expect(origin).toHaveBeenCalledTimes(3);
});

test("origin timeout aborts once and expired or forged admission permits zero reads", async () => {
  const origin = vi.fn(async () => new Promise<null>(() => undefined));
  const input = { activeAt: start, expiresAt: start + day, netRemainingClassB: 100_000, remainingWorkerB: 0 };
  const request = new Request("https://media.example" + path);
  const handle = createMediaHandler({ origin, clock: () => start, admission: admitPublicOrigin(input), timeoutMs: 5 });
  expect((await handle(request)).status).toBe(502);
  expect(origin).toHaveBeenCalledExactlyOnceWith({ method: "GET", digest, role: "thumb", signal: expect.objectContaining({ aborted: true }) });
  const disabled = createMediaHandler({ origin, clock: () => start, admission: { activeAt: start, expiresAt: start + day } });
  expect((await disabled(request)).status).toBe(503);
  expect(origin).toHaveBeenCalledTimes(1);
});

test("public admission requires every observation field at runtime", async () => {
  const input = { activeAt: start, expiresAt: start + day, netRemainingClassB: 100_000, remainingWorkerB: 0 };
  const read = vi.fn(async () => ({ bytes: bytes.length, body: bytes }));
  for (const key of Object.keys(input) as Array<keyof typeof input>) {
    const incomplete: Partial<typeof input> = { ...input };
    delete incomplete[key];
    const admission = admitPublicOrigin(incomplete as typeof input);
    expect((await createMediaHandler({ origin: read, clock: () => start, admission })(new Request("https://media.example" + path))).status).toBe(503);
    expect(admission).toBeNull();
  }
  expect(read).not.toHaveBeenCalled();
});

test("a stalled optional cache cannot block a response or cause extra origin calls", async () => {
  const admission = admitPublicOrigin({ activeAt: start, expiresAt: start + day, netRemainingClassB: 100_000, remainingWorkerB: 0 });
  const read = vi.fn(async () => ({ bytes: bytes.length, body: bytes }));
  const stalled = <T>() => new Promise<T>(() => undefined);
  const request = new Request("https://media.example" + path);
  const handle = (cache: NonNullable<Parameters<typeof createMediaHandler>[0]["cache"]>) =>
    createMediaHandler({ origin: read, clock: () => start, admission, cache, timeoutMs: 5 });
  const result = (cache: NonNullable<Parameters<typeof createMediaHandler>[0]["cache"]>) =>
    Promise.race([handle(cache)(request).then(response => response.status), new Promise<number>(resolve => setTimeout(() => resolve(0), 100))]);
  expect(await result({ get: stalled, put: async () => {} })).toBe(503);
  expect(read).not.toHaveBeenCalled();
  expect(await result({ get: async () => undefined, put: stalled })).toBe(200);
  expect(read).toHaveBeenCalledTimes(1);
});
