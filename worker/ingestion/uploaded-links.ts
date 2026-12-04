import { constants } from "node:fs";
import { mkdir, open, readdir, rename } from "node:fs/promises";
import { join } from "node:path";
import type { Fence } from "../../lib/db/types";
import type { PublicationWriter } from "../../lib/db/writer";
import { sha256 } from "../../lib/ingestion/discovery";
import { isUploadedLinkSource, uploadedLinkBatchLimit, uploadedLinkSource } from "../../lib/ingestion/sources";

const filenamePattern = /^publisher-links-([a-f0-9]{64})\.json$/;
const byteLimit = 2_500_000;
class InvalidBatch extends Error {}

async function readBatch(filename: string, digest: string) {
  const file = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let content: Buffer;
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > byteLimit) throw new InvalidBatch();
    const buffer = Buffer.alloc(stat.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length !== stat.size) throw new InvalidBatch();
    content = buffer.subarray(0, length);
  } finally { await file.close(); }
  if (sha256(content) !== digest) throw new InvalidBatch();
  let json: unknown;
  try { json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(content)); }
  catch { throw new InvalidBatch(); }
  if (!Array.isArray(json) || json.length > uploadedLinkBatchLimit ||
      !json.every(value => typeof value === "string" && value.length > 0 && value.length <= 2048)) throw new InvalidBatch();
  return json as string[];
}

export async function importUploadedLinkInbox(directory: string, writer: PublicationWriter, fence: Fence,
  heartbeat: () => Promise<unknown>) {
  const counts = { disabled: false, processed: 0, rejected: 0, imported: 0, duplicates: 0, skipped: 0, errors: 0 };
  const source = await writer.getEnabledDiscoverySource(uploadedLinkSource.id);
  if (!source || !isUploadedLinkSource(source)) return { ...counts, disabled: true };
  const incoming = join(directory, "incoming");
  let files;
  try { files = await readdir(incoming, { withFileTypes: true }); }
  catch { return { ...counts, errors: 1 }; }
  const names = files.filter(entry => entry.isFile() && filenamePattern.test(entry.name)).map(entry => entry.name).sort();

  async function archive(name: string, folder: "processed" | "rejected") {
    const destination = join(directory, folder);
    await mkdir(destination, { mode: 0o700, recursive: true });
    await rename(join(incoming, name), join(destination, name));
  }

  for (const name of names.slice(0, 4)) {
    const batchDigest = filenamePattern.exec(name)![1];
    try {
      let links;
      try { links = await readBatch(join(incoming, name), batchDigest); }
      catch (error) {
        if (!(error instanceof InvalidBatch)) throw error;
        await archive(name, "rejected");
        counts.rejected++;
        continue;
      }
      for (let offset = 0; offset < links.length; offset += 25) {
        await heartbeat();
        const result = await writer.importUploadedLinks(fence, batchDigest, links.slice(offset, offset + 25));
        counts.imported += result.imported;
        counts.duplicates += result.duplicates;
        counts.skipped += result.skipped;
      }
      await archive(name, "processed");
      counts.processed++;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") counts.errors++;
    }
  }
  return counts;
}
