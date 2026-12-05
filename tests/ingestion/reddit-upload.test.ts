import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { expect, test } from "vitest";
import { createRedditUploadServer, redditUploadPath } from "../../worker/ingestion/reddit-upload";
import { filterLinks, sendLinks } from "../../extensions/dobrovinky-reddit/upload.js";

const token = "a".repeat(64);
const tokenDigest = createHash("sha256").update(token).digest();
const publisher = "https://example.org/article";

test("Chrome filters internal, unsafe and repeated URLs and submits the strict array to its fixed HTTPS endpoint", async () => {
  const links = filterLinks([publisher, `${publisher}#top`, "https://www.reddit.com/gallery/a", "file:///etc/hosts",
    "https://account:password@example.org/article", "https://example.org/signed?token=example", "https://example.org/next"]);
  expect(links).toEqual([publisher, "https://example.org/next"]);
  await withReceiver(async (send) => {
    const receipt = await sendLinks(links, token, async (url: string, options: RequestInit) => {
      expect(url).toBe(`https://91.107.230.6${redditUploadPath}`);
      expect(options.redirect).toBe("error");
      expect(options.credentials).toBe("omit");
      const headers = new Headers(options.headers);
      return send(String(options.body), { authorization: headers.get("authorization")!, type: headers.get("content-type")! });
    });
    expect(receipt).toEqual({ queued: 2, duplicates: 0 });
  });
});

test("the receiver stages one complete, digest-named batch for canonical links and retries safely", async () => {
  await withReceiver(async (send, incoming) => {
    const body = JSON.stringify([`${publisher}?utm_source=reddit`, publisher, "https://www.reddit.com/gallery/example"]);
    const responses = await Promise.all([send(body), send(body)]);
    expect(responses.map(response => response.status).sort()).toEqual([202, 202]);
    const receipts = await Promise.all(responses.map(response => response.json()));
    expect(receipts.map(receipt => receipt.links)).toEqual([1, 1]);
    expect(receipts.map(receipt => receipt.duplicate).sort()).toEqual([false, true]);
    const [file, ...others] = await readdir(incoming);
    expect(others).toEqual([]);
    const bytes = await readFile(join(incoming, file));
    expect(file).toBe(`publisher-links-${createHash("sha256").update(bytes).digest("hex")}.json`);
    expect(JSON.parse(bytes.toString())).toEqual([publisher]);
  });
});

test("the receiver rejects unauthorized, malformed, oversized and out-of-scope requests before queuing", async () => {
  await withReceiver(async (send, incoming) => {
    const valid = JSON.stringify([publisher]);
    expect((await send(valid, { authorization: "Bearer wrong" })).status).toBe(401);
    expect((await send(valid, { authorization: `Bearer ${"b".repeat(64)}` })).status).toBe(401);
    expect((await send(valid, { type: "text/plain" })).status).toBe(415);
    expect((await send(valid, { encoding: "gzip" })).status).toBe(415);
    expect((await send(valid, { method: "PUT" })).status).toBe(405);
    expect((await send(valid, { path: `${redditUploadPath}?file=ignored` })).status).toBe(404);
    expect((await send(" ".repeat(513 * 1024))).status).toBe(413);
    for (const body of ["[", "[]", '{"urls":[]}', '[{"file":"ignored"}]',
      JSON.stringify(Array(201).fill(publisher)), JSON.stringify([`${publisher}${"a".repeat(2048)}`]),
      JSON.stringify([publisher, "https://127.0.0.1/local"]), JSON.stringify(["https://name:password@example.org/post"]),
      JSON.stringify(["file:///etc/hosts"]), JSON.stringify(["http://example.org/article"])]) {
      expect((await send(body)).status).toBe(400);
    }
    expect(await readdir(incoming)).toEqual([]);
  });
});

test("the receiver refuses a new batch when its inbox is full", async () => {
  await withReceiver(async (send, incoming) => {
    for (let index = 0; index < 128; index++) {
      await writeFile(join(incoming, `publisher-links-${index.toString(16).padStart(64, "0")}.json`), "[]");
    }
    expect((await send(JSON.stringify([publisher]))).status).toBe(429);
    expect(await readdir(incoming)).toHaveLength(128);
  });
});

async function withReceiver(run: (send: (body: string, options?: {
  authorization?: string; type?: string; encoding?: string; path?: string; method?: string;
}) => Promise<Response>, incoming: string) => Promise<void>) {
  const incoming = await mkdtemp(join(tmpdir(), "dobrovinky-upload-test-"));
  const server = createRedditUploadServer({ incoming, tokenDigest });
  try {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await run((body, options) => fetch(origin + (options?.path ?? redditUploadPath), {
      method: options?.method ?? "POST",
      headers: { authorization: options?.authorization ?? `Bearer ${token}`,
        "content-type": options?.type ?? "application/json",
        ...(options?.encoding ? { "content-encoding": options.encoding } : {}) },
      body,
    }), incoming);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(incoming, { recursive: true, force: true });
  }
}
