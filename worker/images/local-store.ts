import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, mkdir, open, realpath, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { renditionByteCaps } from "../../lib/db/types";
import type { MediaRead } from "../../lib/images/delivery";
import { imageDigest, mediaPhysicalKey } from "../../lib/images/storage";
import type { ImmutableStore } from "../../lib/images/storage";

const maxRenditionBytes = renditionByteCaps["article-lead"];
const isCode = (error: unknown, code: string) => (error as NodeJS.ErrnoException)?.code === code;

/** Local offline adapter. The root belongs to the trusted worker and must not be publicly mounted. */
export function createLocalMediaStore(root: string, bucket: string, options?: { mediaGroup: number; ownerUid?: number }) {
  mediaPhysicalKey(bucket, "0".repeat(64));
  const group = options?.mediaGroup;
  if (group !== undefined && (!Number.isSafeInteger(group) || group < 0 || group >= 0xffffffff || !process.getuid)) throw new Error("Invalid media group");
  const owner = options?.ownerUid ?? process.getuid?.();
  if (group !== undefined && (!Number.isSafeInteger(owner) || owner! < 0 || owner! >= 0xffffffff)) throw new Error("Invalid media owner");
  const parentPath = resolve(root);
  const directory = join(parentPath, bucket);
  const fileFor = (key: string) => {
    const match = /^([a-z0-9-]+)\/([0-9a-f]{64})\.webp$/.exec(key);
    if (!match || match[1] !== bucket) throw new Error("Invalid local media key");
    return join(directory, match[2] + ".webp");
  };

  const verifyDirectory = async () => {
    const dir = await lstat(directory);
    if (!dir.isDirectory() || (owner !== undefined && dir.uid !== owner) ||
        (group === undefined ? (dir.mode & 0o077) !== 0 :
          dir.gid !== group || (dir.mode & 0o7777) !== 0o2750 || await realpath(directory) !== directory)) {
      throw new Error("Local media directory must be private and correctly configured");
    }
  };
  const verifyObject = (stat: import("node:fs").Stats) => {
    if (group !== undefined && (stat.uid !== owner || stat.gid !== group || (stat.mode & 0o7777) !== 0o640)) {
      throw new Error("Invalid local media object permissions");
    }
  };

  const readFile = async (key: string, limit: number, signal: AbortSignal, head: boolean) => {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > maxRenditionBytes) throw new Error("Invalid media byte bound");
    signal.throwIfAborted();
    const filename = fileFor(key);
    if (group !== undefined) await verifyDirectory();
    const handle = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(error => {
      if (isCode(error, "ENOENT")) return null;
      throw error;
    });
    if (!handle) return null;
    try {
      const stat = await handle.stat();
      verifyObject(stat);
      if (!stat.isFile() || stat.size < 1 || stat.size > limit) throw new Error("Local object exceeds byte bound");
      signal.throwIfAborted();
      if (head) return { bytes: stat.size };
      const body = Buffer.alloc(stat.size);
      let offset = 0;
      while (offset < body.length) {
        signal.throwIfAborted();
        const { bytesRead } = await handle.read(body, offset, body.length - offset, offset);
        if (!bytesRead) throw new Error("Incomplete local object");
        offset += bytesRead;
      }
      return { bytes: body.length, body };
    } finally {
      await handle.close();
    }
  };

  const store: ImmutableStore = {
    async create({ key, data, digest, signal }) {
      const file = fileFor(key);
      if (group !== undefined && process.getuid!() !== owner) throw new Error("Only the media owner may create objects");
      if (key !== mediaPhysicalKey(bucket, digest) || data.length < 1 || data.length > maxRenditionBytes ||
          imageDigest(data) !== digest) throw new Error("Invalid local media checksum or size");
      if (signal.aborted) return { kind: "unsent" };
      if (group === undefined) {
        await mkdir(directory, { mode: 0o700 }).catch(error => {
          if (!isCode(error, "EEXIST")) throw error;
        });
      }
      await verifyDirectory();
      const temporary = join(directory, "." + randomUUID() + ".tmp");
      const handle = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
      try {
        try {
          if (signal.aborted) return { kind: "unsent" };
          await handle.writeFile(data);
          await handle.sync();
          if (group !== undefined) {
            const before = await handle.stat();
            if (!before.isFile() || before.uid !== owner || before.gid !== group || (before.mode & 0o7777) !== 0o600) {
              throw new Error("Invalid local media temporary permissions");
            }
            await handle.chmod(0o640);
            verifyObject(await handle.stat());
            await handle.sync();
          }
        } finally {
          await handle.close();
        }
        if (signal.aborted) return { kind: "unsent" };
        const created = await link(temporary, file).then(() => true, error => {
          if (isCode(error, "EEXIST")) return false;
          throw error;
        });
        if (!created && group !== undefined) {
          const existing = await readFile(key, maxRenditionBytes, signal, true);
          if (!existing) throw new Error("Existing local media object disappeared");
        }
        for (const path of [directory, parentPath]) {
          const parent = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
          try { await parent.sync(); } finally { await parent.close(); }
        }
        return created ? { kind: "created", digest, bytes: data.length } : { kind: "exists" };
      } finally {
        await unlink(temporary);
      }
    },
    async read({ key, limit, signal }) {
      return (await readFile(key, limit, signal, false))?.body ?? null;
    },
  };

  const origin: MediaRead = ({ method, digest, role, signal }) =>
    readFile(mediaPhysicalKey(bucket, digest), renditionByteCaps[role], signal, method === "HEAD");
  return { store, origin };
}
