import { parseArgs } from "node:util";
import { createWriter } from "../../lib/db/writer";
import { createIngestion, seedSources } from "./cycle";

export async function runIngestionCli(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { file: { type: "string" } } });
  const [command, extra] = positionals;
  if (extra || (command !== "ingestion-seed" && command !== "ingestion-tick")) throw new Error("Unknown worker command");
  const filename = values.file ?? (process.env.DOBROVINKY_LOCAL_DB || ".local/db/dobrovinky.sqlite");
  const writer = createWriter({ kind: "local", filename });
  try {
    if (command === "ingestion-seed") {
      await seedSources(writer);
      console.log(JSON.stringify({ status: "seeded" }));
    } else {
      console.log(JSON.stringify(await createIngestion({ writer }).tick()));
    }
  } finally { writer.close(); }
}
