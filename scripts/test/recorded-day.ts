import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { publicProvenanceUrl, publisherCandidates } from "../../lib/images/candidates";
import { fingerprintRaster } from "../../lib/images/raster";
import { extractArticle } from "../../lib/ingestion/article";
import { normalizeItems, pollValidators, scopeFor, sha256, type DueSource } from "../../lib/ingestion/discovery";
import { parseFeed } from "../../lib/ingestion/feed";
import { pollIntervalMs, type Conditional, type FetchClock, type FetchKind, type SafeFetch } from "../../lib/ingestion/fetch";
import { FetchError } from "../../lib/ingestion/network-policy";
import { articleFetchScope, imageFetchScope, pilots, type Pilot } from "../../lib/ingestion/sources";

const archiveLimit = 256 * 1024 * 1024;
const lateBy = 120_000;
const cohortLimit = 6;
const messageStatus = /^http-(\d{3})$/;

interface Observation {
  requestUrl: string;
  startedAt: number;
  finishedAt: number;
  requestedValidators?: Conditional;
  status?: number;
  finalUrl?: string;
  mime?: string;
  validators?: Conditional;
  bodySha256?: string;
  priorBodySha256?: string;
  bytes?: number;
  stage?: "preflight" | "request";
  reason?: string;
  retryAt?: number;
}

interface FeedObservation extends Observation {
  sourceId: string;
  admitted?: number;
  prefilterHeld?: number;
}

interface CohortObservation {
  sourceId: string;
  candidateUrl: string;
  feedBodySha256: string;
  outcome: "captured" | "held";
  article: Observation;
  image?: Observation;
  credit?: string;
  reason?: string;
}

interface Slot {
  index: number;
  plannedAt: number;
  outcome: "observed" | "missed";
  startedAt?: number;
  finishedAt?: number;
  feeds: FeedObservation[];
  cohort: CohortObservation[];
}

export interface RecordFeedDayOptions {
  directory: string;
  startAt: number;
  slots: number;
  clock: FetchClock;
  fetch: SafeFetch;
  sources?: readonly Pilot[];
  archiveLimitBytes?: number;
  onSlot?: (slot: Slot) => void;
}

export interface FeedDayManifest {
  schemaVersion: 1;
  receiptVersion: 2;
  startsAt: number;
  endsAt: number;
  requestedSlots: number;
  intervalMs: number;
  completedAt: number;
  slots: Slot[];
}

async function openArchive(directory: string, limit: number) {
  await mkdir(directory, { mode: 0o700 });
  const bodies = join(directory, "bodies");
  await mkdir(bodies, { mode: 0o700 });
  const written = new Set<string>();
  let bytesWritten = 0;
  async function save(filename: string, bytes: Buffer) {
    if (bytesWritten + bytes.length > limit) throw new Error("Recorded-window archive limit exceeded");
    await writeFile(filename, bytes, { mode: 0o600, flag: "wx" });
    bytesWritten += bytes.length;
  }
  return {
    async json(filename: string, value: unknown) {
      const target = join(directory, filename);
      const pending = target + ".tmp";
      await save(pending, Buffer.from(JSON.stringify(value) + "\n"));
      await rename(pending, target);
    },
    async body(bytes: Buffer) {
      const digest = sha256(bytes);
      const filename = join(bodies, digest);
      if (written.has(digest)) {
        if (sha256(await readFile(filename)) !== digest) throw new Error("Recorded body digest mismatch");
      } else {
        await save(filename, bytes);
        written.add(digest);
      }
      return digest;
    },
  };
}

function directSource(pilot: Pilot): DueSource {
  const { source } = pilot;
  return {
    id: source.id, kind: "news", adapterKey: source.adapterKey, adapterVersion: source.adapterVersion,
    url: source.url, language: source.language, attribution: source.attribution, termsUrl: source.termsUrl ?? null,
    revision: source.revision, enabled: true, rank: source.rank ?? 0, periodMs: pollIntervalMs,
    hostPaths: source.hostPaths ?? [], categories: source.categories ?? [], minimumDelayMs: source.minimumDelayMs ?? 3000,
    robotsException: null, poll: { watermark: 0, nextDueAt: 0, failures: 0, etag: null, lastModified: null },
  };
}

export async function recordFeedDay(options: RecordFeedDayOptions): Promise<FeedDayManifest> {
  const { directory, startAt, slots, clock, fetch, sources = pilots, archiveLimitBytes = archiveLimit, onSlot } = options;
  if (!Number.isSafeInteger(startAt) || startAt < 0 || !Number.isInteger(slots) || slots < 1 || slots > 96 ||
      !Number.isInteger(archiveLimitBytes) || archiveLimitBytes < 1 || archiveLimitBytes > archiveLimit) {
    throw new Error("Invalid recording window or archive limit");
  }
  const archive = await openArchive(directory, archiveLimitBytes);
  const end = startAt + slots * pollIntervalMs;
  const session = { schemaVersion: 1 as const, receiptVersion: 2 as const, startsAt: startAt, endsAt: end,
    requestedSlots: slots, intervalMs: pollIntervalMs };
  await archive.json("session.json", { ...session, sources: sources.map(p => ({ id: p.source.id, url: p.source.url })) });

  const previous = new Map<string, { digest: string; validators: Conditional }>();
  const attempted = new Set<string>();
  const capturedLanguages = new Set<string>();
  const observations: Slot[] = [];

  async function observe(url: string, kind: FetchKind, scope: Parameters<SafeFetch>[2], conditional?: Conditional) {
    const request = { requestUrl: url, startedAt: clock.now(), ...(conditional ? { requestedValidators: conditional } : {}) };
    let authorized = false;
    let response: Awaited<ReturnType<SafeFetch>>;
    const checkDeadline = () => { if (clock.now() >= end) throw new FetchError("window-ended"); };
    try {
      checkDeadline();
      response = await fetch(url, kind, scope, conditional, async () => { checkDeadline(); authorized = true; });
    }
    catch (error) {
      if (!(error instanceof FetchError)) throw error;
      const status = authorized ? messageStatus.exec(error.reason)?.[1] : undefined;
      const receipt: Observation = { ...request, finishedAt: clock.now(), stage: authorized ? "request" : "preflight",
        reason: error.reason, retryAt: error.retryAt, ...(status ? { status: Number(status) } : {}) };
      return { receipt };
    }
    const receipt: Observation = { ...request, finishedAt: clock.now(), status: response.status,
      finalUrl: response.url.href, mime: response.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase(),
      validators: pollValidators(response) };
    if (receipt.finishedAt >= end) return { receipt: { ...receipt, reason: "window-ended" } };
    if (response.status === 200) {
      receipt.bodySha256 = await archive.body(response.body);
      receipt.bytes = response.body.length;
    }
    return { receipt, response };
  }

  async function captureCandidate(pilot: Pilot, source: DueSource, candidateUrl: string, feedBodySha256: string) {
    const scope = scopeFor(source);
    const { receipt: article, response } = await observe(candidateUrl, "article", articleFetchScope(pilot, scope, new URL(candidateUrl)));
    const record: CohortObservation = { sourceId: source.id, candidateUrl, feedBodySha256, article, outcome: "held" };
    if (!response) return { ...record, reason: article.reason };
    const extraction = extractArticle(response.body, response.url, pilot);
    if (extraction.kind === "hold") return { ...record, reason: extraction.reason };
    const [lead] = publisherCandidates(extraction.original, source.id);
    if (!lead) return { ...record, reason: "no-credited-lead" };
    const imageScope = imageFetchScope(pilot, scope, lead.assetUrl);
    const allowsRaster = (url: URL) => {
      try { return publicProvenanceUrl(url.href) === url.href && (imageScope.allows?.(url) ?? true); }
      catch { return false; }
    };
    if (!allowsRaster(new URL(lead.assetUrl))) return { ...record, reason: "image-provenance" };
    const { receipt: image, response: raster } = await observe(lead.assetUrl, "raster", { ...imageScope, allows: allowsRaster });
    const withImage = { ...record, image, credit: lead.credit };
    if (!raster) return { ...withImage, reason: image.reason };
    if ((await fingerprintRaster(raster.body)).status !== "ok") return { ...withImage, reason: "image-decode" };
    return { ...withImage, outcome: "captured" as const };
  }

  async function pollSlot(slot: Slot) {
    const languagesAttempted = new Set<string>();
    for (const pilot of sources) {
      const source = directSource(pilot);
      const prior = previous.get(source.id);
      const { receipt, response } = await observe(source.url, "feed", {
        ...scopeFor(source), allows: url => url.href === source.url,
      }, prior?.validators);
      const feed: FeedObservation = { sourceId: source.id, ...receipt };
      slot.feeds.push(feed);
      if (receipt.status === 304 && response && prior) {
        feed.priorBodySha256 = prior.digest;
        previous.set(source.id, { digest: prior.digest, validators: {
          etag: feed.validators?.etag ?? prior.validators.etag,
          lastModified: feed.validators?.lastModified ?? prior.validators.lastModified,
        } });
      }
      if (!response || !feed.bodySha256) continue;
      let candidates: ReturnType<typeof normalizeItems>;
      try { candidates = normalizeItems(parseFeed(response.body), pilot, source, response.url, clock.now(), []); }
      catch (error) {
        if (!(error instanceof FetchError)) throw error;
        feed.reason = error.reason;
        continue;
      }
      previous.set(source.id, { digest: feed.bodySha256, validators: feed.validators ?? {} });
      feed.admitted = candidates.length;
      feed.prefilterHeld = candidates.filter(item => item.prefilter?.decision !== "pass").length;
      const language = source.language === "cs" ? "cs" : "foreign";
      if (attempted.size >= cohortLimit || capturedLanguages.has(language) || languagesAttempted.has(language)) continue;
      const candidate = candidates.find(item => item.prefilter?.decision === "pass" && !attempted.has(item.canonicalUrl));
      if (!candidate) continue;
      languagesAttempted.add(language);
      attempted.add(candidate.canonicalUrl);
      const sample = await captureCandidate(pilot, source, candidate.canonicalUrl, feed.bodySha256);
      slot.cohort.push(sample);
      if (sample.outcome === "captured") capturedLanguages.add(language);
    }
  }

  async function waitUntil(time: number) {
    let remaining = time - clock.now();
    while (remaining > 0) {
      await clock.sleep(remaining);
      remaining = time - clock.now();
    }
  }

  for (let index = 0; index < slots; index++) {
    const plannedAt = startAt + index * pollIntervalMs;
    await waitUntil(plannedAt);
    const startedAt = clock.now();
    const slot: Slot = { index, plannedAt, outcome: "missed", feeds: [], cohort: [] };
    if (startedAt - plannedAt < lateBy) {
      slot.outcome = "observed";
      slot.startedAt = startedAt;
      await pollSlot(slot);
      slot.finishedAt = clock.now();
    }
    await archive.json(`slot-${String(index).padStart(3, "0")}.json`, slot);
    observations.push(slot);
    onSlot?.(slot);
  }
  await waitUntil(end);
  const manifest: FeedDayManifest = { ...session, completedAt: clock.now(), slots: observations };
  await archive.json("manifest.json", manifest);
  return manifest;
}
