import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createRedditUploadServer } from "./reddit-upload";

async function main() {
  if (process.env.LISTEN_PID !== String(process.pid) || process.env.LISTEN_FDS !== "1") {
    throw new Error("Reddit upload requires a single systemd listener");
  }
  const credentials = process.env.CREDENTIALS_DIRECTORY;
  if (!credentials) throw new Error("Missing systemd credential directory");
  const digest = (await readFile(join(credentials, "token-sha256"), "utf8")).trim();
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid token digest");
  const server = createRedditUploadServer({
    incoming: "/srv/dobrovinky-ingestion/journal/uploaded-links/incoming",
    tokenDigest: Buffer.from(digest, "hex"),
  });
  server.listen({ fd: 3 });
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : "Reddit upload service failed to start");
  process.exitCode = 1;
});
