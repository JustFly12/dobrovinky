import { parseArgs } from "node:util";
import { createWriter } from "../../lib/db/writer";
import { createIngestion, seedSources } from "./cycle";

export async function runIngestionCli(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    file: { type: "string" }, hosted: { type: "boolean" },
  } });
  const [command, extra] = positionals;
  if (extra || (command !== "ingestion-seed" && command !== "ingestion-tick")) throw new Error("Unknown worker command");
  let writer: ReturnType<typeof createWriter>;
  if (values.hosted) {
    const primaryUrl = process.env.DOBROVINKY_WRITER_PRIMARY_URL;
    const token = process.env.DOBROVINKY_WRITER_TOKEN;
    if (command !== "ingestion-tick" || values.file !== undefined || !primaryUrl || !token || !/^[\x21-\x7e]+$/.test(token)) {
      throw new Error("Invalid hosted ingestion configuration");
    }
    try { writer = createWriter({ kind: "hosted", primaryUrl, token }); }
    catch { throw new Error("Invalid hosted ingestion configuration"); }
  } else {
    const filename = values.file ?? (process.env.DOBROVINKY_LOCAL_DB || ".local/db/dobrovinky.sqlite");
    writer = createWriter({ kind: "local", filename });
  }
  try {
    if (command === "ingestion-seed") {
      await seedSources(writer);
      console.log(JSON.stringify({ status: "seeded" }));
    } else {
      const { DOBROVINKY_REDDIT_CLIENT_ID: clientId, DOBROVINKY_REDDIT_CLIENT_SECRET: clientSecret,
        DOBROVINKY_REDDIT_USERNAME: username } = process.env;
      const redditOAuth = clientId && clientSecret && username ? { clientId, clientSecret, username } : undefined;
      console.log(JSON.stringify(await createIngestion({ writer, redditOAuth }).tick()));
    }
  } finally { writer.close(); }
}
