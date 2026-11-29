import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createLocalMediaStore } from "../../worker/images/local-store";
import { imageDigest } from "../../lib/images/storage";

test("the local store creates one write-once digest key and serves bounded GET/HEAD reads", async () => {
  const directory = await mkdtemp(join(tmpdir(), "dobrovinky-media-"));
  try {
    const adapter = createLocalMediaStore(directory, "test-bucket");
    const bytes = Buffer.from("synthetic storage fixture");
    const digest = imageDigest(bytes);
    const key = "test-bucket/" + digest + ".webp";
    const signal = new AbortController().signal;
    const request = { key, digest, data: bytes, signal };
    const receipts = await Promise.all([adapter.store.create(request), adapter.store.create(request)]);
    expect(receipts.map(receipt => receipt.kind).sort()).toEqual(["created", "exists"]);
    await expect(adapter.store.create({ ...request, data: Buffer.from("replaced") })).rejects.toThrow(/checksum/);
    await expect(adapter.store.read({ key, limit: bytes.length - 1, signal })).rejects.toThrow(/bound/);
    await expect(adapter.origin({ digest, role: "thumb", method: "HEAD", signal })).resolves.toEqual({ bytes: bytes.length });
    await expect(adapter.origin({ digest, role: "thumb", method: "GET", signal })).resolves.toEqual({ bytes: bytes.length, body: bytes });
    await expect(adapter.store.read({ key: "../" + key, limit: 100, signal })).rejects.toThrow(/key/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
