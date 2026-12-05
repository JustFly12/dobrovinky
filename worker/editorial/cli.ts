import { readFileSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { parseArgs } from "node:util";
import { createWriter } from "../../lib/db/writer";
import { validateMediaDeliveryBase, validateMediaDeliveryOrigin } from "../../lib/db/publication";
import { decodeRefreshSecret, validateRefreshEndpoint } from "../../lib/feed/refresh";
import { validRedditCredentials } from "../../lib/ingestion/reddit-policy";
import { createLocalMediaStore } from "../images/local-store";
import { createR2Store } from "../images/r2-store";
import { createIngestion } from "../ingestion/cycle";
import { createRefreshDelivery } from "../publication/refresh";
import { createNewsWorker } from "./cycle";
import { createEditorialModel, readModelRates } from "./model";

function env(name: string) {
  const value = process.env["DOBROVINKY_" + name];
  if (!value?.trim()) throw new Error("Missing news worker configuration");
  return value;
}

function readTaste(filename?: string): string[] {
  if (!filename) return [];
  if (statSync(filename).size > 16_000_000) throw new Error("Taste profile exceeds limit");
  const profile = JSON.parse(readFileSync(filename, "utf8"));
  if (profile.schemaVersion !== 1 || !Array.isArray(profile.tagSignals)) throw new Error("Invalid taste profile");
  return profile.tagSignals.slice(0, 12).map((signal: { tag: string; direction: string; support: number; total: number }) => {
    if (typeof signal.tag !== "string" || !signal.tag || signal.tag.length > 100 ||
        !["high", "low"].includes(signal.direction) || !Number.isSafeInteger(signal.support) ||
        !Number.isSafeInteger(signal.total) || signal.support < 2 || signal.total < signal.support) throw new Error("Invalid taste signal");
    return JSON.stringify({ tag: signal.tag, ratings: signal.direction, matching: signal.support, total: signal.total });
  });
}

export async function runNewsCli(args: string[]) {
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: { hosted: { type: "boolean" }, file: { type: "string" } } });
  if (positionals.length !== 1 || positionals[0] !== "news-tick" || Boolean(values.hosted) === Boolean(values.file)) {
    throw new Error("Choose a hosted or local database for news-tick");
  }
  const bucket = env("MEDIA_BUCKET");
  const deliveryOrigin = (values.hosted ? validateMediaDeliveryOrigin : validateMediaDeliveryBase)(env("MEDIA_ORIGIN"));
  const rates = readModelRates(env("MODEL_RATES_FILE"));
  const ownerEvidence = readTaste(process.env.DOBROVINKY_TASTE_PROFILE);
  const apiKey = env("OPENAI_API_KEY"), projectId = env("OPENAI_PROJECT_ID"), journalPath = env("JOURNAL_PATH");
  const credentials = { clientId: process.env.DOBROVINKY_REDDIT_CLIENT_ID ?? "",
    clientSecret: process.env.DOBROVINKY_REDDIT_CLIENT_SECRET ?? "", username: process.env.DOBROVINKY_REDDIT_USERNAME ?? "" };
  const hasReddit = Object.values(credentials).some(Boolean);
  if (hasReddit && !validRedditCredentials(credentials)) throw new Error("Incomplete Reddit connection");
  const uploadedLinkInbox = process.env.DOBROVINKY_UPLOADED_LINK_INBOX || undefined;
  if (uploadedLinkInbox && !isAbsolute(uploadedLinkInbox)) throw new Error("Uploaded link inbox requires an absolute path");
  const groupSetting = values.hosted ? undefined : process.env.DOBROVINKY_MEDIA_GROUP_GID;
  if (groupSetting !== undefined && (!/^(0|[1-9][0-9]*)$/.test(groupSetting) ||
      !Number.isSafeInteger(Number(groupSetting)) || Number(groupSetting) >= 0xffffffff)) throw new Error("Invalid media group");
  const store = values.hosted ? createR2Store({ account: env("R2_ACCOUNT"), bucket,
    accessKeyId: env("R2_ACCESS_KEY_ID"), secretAccessKey: env("R2_SECRET_ACCESS_KEY") }) :
    createLocalMediaStore(env("MEDIA_DIRECTORY"), bucket, groupSetting === undefined ? undefined : { mediaGroup: Number(groupSetting) }).store;
  const refreshUrl = process.env.DOBROVINKY_REFRESH_URL, refreshSecret = process.env.DOBROVINKY_REFRESH_SECRET;
  if (Boolean(refreshUrl) !== Boolean(refreshSecret)) throw new Error("Incomplete refresh configuration");
  const refresh = refreshUrl && refreshSecret ? { endpoint: validateRefreshEndpoint(refreshUrl), key: decodeRefreshSecret(refreshSecret) } : undefined;
  const writer = createWriter(values.hosted ? { kind: "hosted", primaryUrl: env("WRITER_PRIMARY_URL"), token: env("WRITER_TOKEN") } :
    { kind: "local", filename: values.file! }, { mediaDeliveryOrigin: deliveryOrigin });
  try {
    const model = createEditorialModel({ writer, apiKey, projectId, journalPath, ...rates });
    const ingestion = createIngestion({ writer, redditOAuth: hasReddit ? credentials : undefined, uploadedLinkInbox });
    return await createNewsWorker({ writer, model, ingestion, ownerEvidence, deliverRefresh: refresh && createRefreshDelivery({ writer, ...refresh }),
      storage: { bucket, deliveryOrigin, store, journalPath, period: new Date().toISOString().slice(0, 7) } }).tick();
  } finally { writer.close(); }
}
