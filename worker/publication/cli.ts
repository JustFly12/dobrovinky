import { parseArgs } from "node:util";
import { createWriter } from "../../lib/db/writer";
import { decodeRefreshSecret, validateRefreshEndpoint } from "../../lib/feed/refresh";
import { createPublicationWorker } from "./cycle";
import { createRefreshDelivery } from "./refresh";

export async function runPublicationCli(args: string[], options: {
  env?: Partial<Record<"DOBROVINKY_REFRESH_URL" | "DOBROVINKY_REFRESH_SECRET" | "DOBROVINKY_LOCAL_DB", string>>;
  clock?: () => number;
  send?: (request: Request) => Promise<Response>;
} = {}) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    file: { type: "string" },
    "policy-version": { type: "string" },
  } });
  if (positionals.length !== 1 || positionals[0] !== "release-tick") throw new Error("Unknown worker command");
  const policyVersion = values["policy-version"];
  if (!policyVersion?.trim()) throw new Error("Release tick requires --policy-version");

  const { env = process.env, clock, send } = options;
  const endpoint = env.DOBROVINKY_REFRESH_URL;
  const encodedKey = env.DOBROVINKY_REFRESH_SECRET;
  if (Boolean(endpoint) !== Boolean(encodedKey)) throw new Error("Invalid refresh configuration");
  const refresh = endpoint ? { endpoint: validateRefreshEndpoint(endpoint), key: decodeRefreshSecret(encodedKey) } : null;
  const filename = values.file ?? (env.DOBROVINKY_LOCAL_DB || ".local/db/dobrovinky.sqlite");
  const writer = createWriter({ kind: "local", filename }, { clock });
  try {
    const deliverRefresh = refresh ? createRefreshDelivery({ writer, ...refresh, clock, send }) : undefined;
    return await createPublicationWorker({ writer, policyVersion, clock, deliverRefresh }).tick();
  } finally { writer.close(); }
}
