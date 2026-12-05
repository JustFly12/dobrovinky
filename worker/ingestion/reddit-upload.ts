import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { link, open, readdir, unlink } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { httpsUrl } from "../../lib/ingestion/network-policy";
import { linkPublisher, uploadedLinkBatchLimit } from "../../lib/ingestion/sources";

export const redditUploadPath = "/dobrovinky/api/intake/reddit-links";
const bodyLimit = 512 * 1024;
const inboxLimit = 128;
const filenamePattern = /^publisher-links-[a-f0-9]{64}\.json$/;

function send(response: ServerResponse, status: number, body: object) {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", connection: "close" });
  response.end(JSON.stringify(body));
}

function hash(value: string) {
  return createHash("sha256").update(value).digest();
}

async function readLinks(request: IncomingMessage, length: number) {
  const body = Buffer.alloc(length);
  let written = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    if (chunk.length > length - written) throw new Error("Invalid request length");
    written += chunk.copy(body, written);
  }
  if (written !== length) throw new Error("Incomplete request");
  const values: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  if (!Array.isArray(values) || values.length < 1 || values.length > uploadedLinkBatchLimit) {
    throw new Error("Invalid link array");
  }

  const canonical = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string" || !value.startsWith("https://")) throw new Error("Invalid link");
    const url = httpsUrl(value);
    const target = linkPublisher(url.href);
    if (target?.supported && target.canonical.href.length <= 2048) canonical.add(target.canonical.href);
  }
  return [...canonical];
}

async function queueBatch(incoming: string, links: string[]) {
  if (links.length === 0) return { links: 0, duplicate: false };
  const body = JSON.stringify(links) + "\n";
  const name = `publisher-links-${hash(body).toString("hex")}.json`;
  const files = (await readdir(incoming)).filter(file => filenamePattern.test(file));
  if (files.includes(name)) return { links: links.length, duplicate: true };
  if (files.length >= inboxLimit) return undefined;

  const temporary = join(incoming, `.reddit-upload-${randomUUID()}.part`);
  const file = await open(temporary, "wx", 0o640);
  try {
    try {
      await file.writeFile(body);
      await file.sync();
    } finally { await file.close(); }
    try { await link(temporary, join(incoming, name)); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return { links: links.length, duplicate: true };
      throw error;
    }
    const directory = await open(incoming, "r");
    try { await directory.sync(); } finally { await directory.close(); }
    return { links: links.length, duplicate: false };
  } finally { await unlink(temporary); }
}

export function createRedditUploadServer({ incoming, tokenDigest }: { incoming: string; tokenDigest: Buffer }) {
  if (tokenDigest.length !== 32) throw new Error("A SHA-256 token digest is required");
  let queue: Promise<unknown> = Promise.resolve();
  const server = createServer({ headersTimeout: 5_000, requestTimeout: 10_000,
    connectionsCheckingInterval: 1_000, maxHeaderSize: 4096 }, async (request, response) => {
    if (request.url !== redditUploadPath) return send(response, 404, { error: "not-found" });
    if (request.method !== "POST") {
      response.setHeader("allow", "POST");
      return send(response, 405, { error: "method-not-allowed" });
    }
    const credential = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.authorization ?? "");
    if (!credential || !timingSafeEqual(hash(credential[1]), tokenDigest)) {
      return send(response, 401, { error: "unauthorized" });
    }
    if (request.headers["content-type"] !== "application/json" || request.headers["content-encoding"] !== undefined) {
      return send(response, 415, { error: "json-required" });
    }
    const length = Number(request.headers["content-length"]);
    if (!Number.isSafeInteger(length) || length < 1) return send(response, 400, { error: "invalid-length" });
    if (length > bodyLimit) return send(response, 413, { error: "batch-too-large" });

    let links: string[];
    try { links = await readLinks(request, length); }
    catch { return send(response, 400, { error: "invalid-link-array" }); }

    const write = queue.then(() => queueBatch(incoming, links));
    queue = write.catch(() => {});
    try {
      const result = await write;
      if (!result) return send(response, 429, { error: "inbox-full" });
      return send(response, 202, result);
    } catch { return send(response, 503, { error: "inbox-unavailable" }); }
  });
  server.maxConnections = 16;
  server.on("checkContinue", (_request, response) => send(response, 417, { error: "expectation-not-supported" }));
  return server;
}
