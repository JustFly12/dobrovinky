import { mkdir, realpath } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { createSafeFetch, pollIntervalMs } from "../../lib/ingestion/fetch";
import { FetchError } from "../../lib/ingestion/network-policy";
import { recordFeedDay } from "./recorded-day";

async function main() {
  const { values } = parseArgs({ options: { hours: { type: "string" }, run: { type: "string" } } });
  if (values.hours !== "14" && values.hours !== "24" || !values.run ||
      !/^\d{8}T\d{6}Z$/.test(values.run)) throw new Error("Specify --hours 14 or 24 and --run YYYYMMDDTHHMMSSZ");
  const root = resolve(".local/t501-captures");
  await mkdir(dirname(root), { recursive: true, mode: 0o700 });
  if (await realpath(dirname(root)) !== dirname(root)) throw new Error("Recording directory must be local and private");
  await mkdir(root, { recursive: true, mode: 0o700 });
  if (await realpath(root) !== root) throw new Error("Recording directory must be local and private");
  const directory = join(root, values.run);
  const startAt = Date.now();
  const clock = { now: Date.now, sleep };
  const slots = Number(values.hours) * 4;
  const endsAt = startAt + slots * pollIntervalMs;
  const fetch = createSafeFetch({ clock, backoffHttpFailures: true, journal: {
    read: async () => ({ lastStartedAt: null, retryAt: 0, failures: 0 }),
    start: async () => {
      if (clock.now() >= endsAt) throw new FetchError("window-ended");
      return null;
    },
    finish: async () => {},
  } });
  const manifest = await recordFeedDay({ directory, startAt, slots, clock, fetch,
    onSlot: slot => console.log(JSON.stringify({ slot: slot.index, outcome: slot.outcome,
      feeds: slot.feeds.map(feed => ({ source: feed.sourceId, status: feed.status, reason: feed.reason })),
      cohort: slot.cohort.map(row => ({ source: row.sourceId, outcome: row.outcome, reason: row.reason })) })),
  });
  console.log(JSON.stringify({ directory, completedAt: new Date(manifest.completedAt).toISOString(),
    slots: manifest.slots.length, observedSlots: manifest.slots.filter(slot => slot.outcome === "observed").length }));
}

process.umask(0o077);
void main().catch(error => {
  console.error(error instanceof Error ? error.message : "Recorded-window capture failed");
  process.exitCode = 1;
});
