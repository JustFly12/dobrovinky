import { parseArgs } from "node:util";
import { createWriter } from "../../lib/db/writer";
import { createPublicationWorker } from "./cycle";

export async function runPublicationCli(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    file: { type: "string" },
    "policy-version": { type: "string" },
  } });
  if (positionals.length !== 1 || positionals[0] !== "release-tick") throw new Error("Unknown worker command");
  const policyVersion = values["policy-version"];
  if (!policyVersion?.trim()) throw new Error("Release tick requires --policy-version");
  const filename = values.file ?? (process.env.DOBROVINKY_LOCAL_DB || ".local/db/dobrovinky.sqlite");
  const writer = createWriter({ kind: "local", filename });
  try {
    console.log(JSON.stringify(await createPublicationWorker({ writer, policyVersion }).tick()));
  } finally { writer.close(); }
}
