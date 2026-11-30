import { createHash } from "node:crypto";
import { AwsClient } from "aws4fetch";
import { imageDigest, type ImmutableStore } from "../../lib/images/storage";
import { renditionByteCaps } from "../../lib/db/types";

export function createR2Store(config: {
  account: string; bucket: string; accessKeyId: string; secretAccessKey: string; transport?: typeof fetch;
}): ImmutableStore {
  if (!/^[a-f0-9]{32}$/.test(config.account) || !/^[a-z0-9][a-z0-9-]{2,62}$/.test(config.bucket) ||
      !config.accessKeyId || !config.secretAccessKey) throw new Error("Invalid R2 writer configuration");
  const signer = new AwsClient({ accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey,
    region: "auto", service: "s3", retries: 0 });
  const origin = "https://" + config.account + ".r2.cloudflarestorage.com/";
  const bound = renditionByteCaps["article-lead"];
  async function send(key: string, method: "PUT" | "GET", signal: AbortSignal, data?: Buffer) {
    const [bucket, filename, extra] = key.split("/");
    if (bucket !== config.bucket || extra !== undefined || !/^[a-f0-9]{64}\.webp$/.test(filename)) throw new Error("Invalid R2 object key");
    const headers: Record<string, string> = {};
    if (data) {
      headers["if-none-match"] = "*";
      headers["content-type"] = "image/webp";
      headers["content-md5"] = createHash("md5").update(data).digest("base64");
    }
    const signed = await signer.sign(origin + key, { method, headers, body: data ? new Uint8Array(data) : undefined,
      aws: { allHeaders: true } });
    return (config.transport ?? fetch)(signed, { signal, redirect: "error" });
  }
  return {
    async create({ key, digest, data, signal }) {
      if (key !== config.bucket + "/" + digest + ".webp" || !data.length || data.length > bound ||
          imageDigest(data) !== digest) throw new Error("Invalid R2 object content");
      if (signal.aborted) return { kind: "unsent" };
      const response = await send(key, "PUT", signal, data);
      await response.body?.cancel();
      if (response.status === 412) return { kind: "exists" };
      if (response.status !== 200 || response.headers.get("etag") !== '"' + createHash("md5").update(data).digest("hex") + '"') {
        throw new Error("R2 write receipt unavailable");
      }
      return { kind: "created", digest, bytes: data.length };
    },
    async read({ key, limit, signal }) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > bound) throw new Error("Invalid R2 byte limit");
      const response = await send(key, "GET", signal);
      if (response.status === 404) { await response.body?.cancel(); return null; }
      const length = Number(response.headers.get("content-length"));
      if (response.status !== 200 || !response.body || !Number.isSafeInteger(length) || length < 1 || length > limit) {
        await response.body?.cancel(); throw new Error("R2 read receipt unavailable");
      }
      const stream = response.body.getReader();
      const bytes = Buffer.alloc(length);
      let offset = 0;
      try {
        for (;;) {
          const chunk = await stream.read();
          if (chunk.done) break;
          if (chunk.value.length + offset > length) { await stream.cancel(); throw new Error("R2 length exceeded"); }
          bytes.set(chunk.value, offset); offset += chunk.value.length;
        }
      } finally { stream.releaseLock(); }
      if (offset !== length) throw new Error("Incomplete R2 object");
      return bytes;
    },
  };
}
