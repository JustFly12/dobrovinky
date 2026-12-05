import { chmod, mkdir, mkdtemp, realpath, rm, stat } from "node:fs/promises";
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


test("explicit media group requires a setgid bucket and rejects unsafe existing objects", async () => {
  const directory = await mkdtemp(join(await realpath(tmpdir()), "dobrovinky-media-group-"));
  const gid = process.getgid!();
  const bucket = join(directory, "test-bucket");
  const data = Buffer.from("group fixture");
  const digest = imageDigest(data), key = `test-bucket/${digest}.webp`;
  const signal = new AbortController().signal;
  try {
    await mkdir(bucket);
    await chmod(bucket, 0o2750);
    const adapter = createLocalMediaStore(directory, "test-bucket", { mediaGroup: gid });
    await expect(adapter.store.create({ key, digest, data, signal })).resolves.toMatchObject({ kind: "created" });
    expect((await stat(join(bucket, `${digest}.webp`))).mode & 0o7777).toBe(0o640);
    await expect(adapter.store.read({ key, limit: 100, signal })).resolves.toEqual(data);
    await chmod(join(bucket, `${digest}.webp`), 0o600);
    await expect(adapter.store.create({ key, digest, data, signal })).rejects.toThrow(/permissions/);
    await expect(adapter.store.read({ key, limit: 100, signal })).rejects.toThrow(/permissions/);
    await chmod(bucket, 0o700);
    await expect(adapter.store.read({ key, limit: 100, signal })).rejects.toThrow(/directory/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
