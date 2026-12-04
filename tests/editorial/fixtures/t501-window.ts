import { isDeepStrictEqual } from "node:util";
import { lstat, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { publicProvenanceUrl, publisherCandidates } from "../../../lib/images/candidates";
import { fingerprintRaster } from "../../../lib/images/raster";
import { extractArticle } from "../../../lib/ingestion/article";
import { sha256 } from "../../../lib/ingestion/discovery";
import { parseFeed } from "../../../lib/ingestion/feed";
import { pollIntervalMs, type Conditional, type Dispatch } from "../../../lib/ingestion/fetch";
import { permitted } from "../../../lib/ingestion/network-policy";
import { imageFetchScope, normalizeArticleUrl, type Pilot } from "../../../lib/ingestion/sources";
import type { FeedDayManifest } from "../../../scripts/test/recorded-day";

type Slot = FeedDayManifest["slots"][number];
type Receipt = Slot["cohort"][number]["article"];
type Original = Extract<ReturnType<typeof extractArticle>, { kind: "whole" }>["original"];
type Route = { receipt: Receipt; body: Buffer; status: 200 | 304 };
type Sample = { sourceId: string; url: string; feedDigest: string; article?: Route; original?: Original;
  image?: Route; hold?: string };

function requireEvidence(ok: unknown, detail: string): asserts ok {
  if (!ok) throw new Error("T-501 archive: " + detail);
}

function conditionalHeaders(validators?: Conditional) {
  return { etag: validators?.etag ?? undefined, modified: validators?.lastModified ?? undefined };
}

export async function loadRecordedWindow(directory: string, expected: {
  startsAt: number; slots: number; sources: readonly Pilot[];
}) {
  const { startsAt, slots: count, sources } = expected;
  const endsAt = startsAt + count * pollIntervalMs;
  const bodies = new Map<string, Buffer>();
  const files = await readdir(directory, { withFileTypes: true });
  const bodyDirectory = join(directory, "bodies");
  requireEvidence(files.some(file => file.name === "bodies" && file.isDirectory()), "missing body directory");
  const bodyFiles = await readdir(bodyDirectory, { withFileTypes: true });
  let archiveBytes = 0;
  for (const [root, entries] of [[directory, files], [bodyDirectory, bodyFiles]] as const) {
    for (const file of entries) {
      if (root === directory && file.name === "bodies") continue;
      requireEvidence(file.isFile(), "archive contains a non-file entry");
      archiveBytes += (await lstat(join(root, file.name))).size;
      requireEvidence(archiveBytes <= 256 * 1024 * 1024, "archive exceeds 256 MiB");
    }
  }
  const json = async (name: string) => JSON.parse(await readFile(join(directory, name), "utf8"));
  const { slots: receipts, completedAt, ...window } = await json("manifest.json") as
    Omit<FeedDayManifest, "receiptVersion"> & { receiptVersion?: 2 };
  const session = await json("session.json");
  requireEvidence(window.schemaVersion === 1 && (window.receiptVersion === undefined || window.receiptVersion === 2) &&
    window.startsAt === startsAt && window.endsAt === endsAt && window.requestedSlots === count &&
    window.intervalMs === pollIntervalMs && Number.isSafeInteger(completedAt) && completedAt >= endsAt &&
    receipts.length === count && isDeepStrictEqual(session, {
      ...window, sources: sources.map(({ source }) => ({ id: source.id, url: source.url })),
    }), "final manifest does not match the authorized session");

  async function body(receipt: Receipt) {
    const digest = receipt.bodySha256;
    requireEvidence(digest && /^[a-f0-9]{64}$/.test(digest) && Number.isSafeInteger(receipt.bytes),
      "invalid recorded body reference");
    const bytes = bodies.get(digest) ?? await readFile(join(bodyDirectory, digest)).catch(() => undefined);
    requireEvidence(bytes, "missing recorded body");
    requireEvidence(bytes.length === receipt.bytes && (bodies.has(digest) || sha256(bytes) === digest),
      "body digest or size mismatch");
    bodies.set(digest, bytes);
    return bytes;
  }

  const diagnostics: Array<{ slot: number; receipt: Receipt; kind: "outside-window" | "no-http-response" }> = [];
  function eligible(receipt: Receipt, slot: Slot) {
    const { startedAt, finishedAt } = receipt;
    const inWindow = Number.isSafeInteger(startedAt) && Number.isSafeInteger(finishedAt) &&
      startedAt >= startsAt && finishedAt >= startedAt && finishedAt < endsAt;
    if (!inWindow || !receipt.finalUrl || receipt.stage === "preflight") {
      diagnostics.push({ slot: slot.index, receipt, kind: inWindow ? "no-http-response" : "outside-window" });
      return false;
    }
    requireEvidence(slot.startedAt !== undefined && slot.finishedAt !== undefined &&
      startedAt >= slot.startedAt && finishedAt <= slot.finishedAt, "response is outside its slot receipt");
    return true;
  }

  const baselines = new Map<string, { digest: string; validators: Conditional }>();
  const slots: Array<{ at: number; outcome: Slot["outcome"]; feeds: Map<string, Route> }> = [];
  const cohort: Sample[] = [];
  for (const [index, slot] of receipts.entries()) {
    const at = startsAt + index * pollIntervalMs;
    requireEvidence(slot.index === index && slot.plannedAt === at &&
      isDeepStrictEqual(slot, await json(`slot-${String(index).padStart(3, "0")}.json`)), "slot receipt mismatch");
    const feeds = new Map<string, Route>();
    slots.push({ at, outcome: slot.outcome, feeds });
    if (slot.outcome === "missed") {
      requireEvidence(!slot.feeds.length && !slot.cohort.length, "missed slot contains requests");
      continue;
    }
    requireEvidence(slot.outcome === "observed" && slot.startedAt !== undefined && slot.startedAt >= at &&
      slot.finishedAt !== undefined && slot.finishedAt >= slot.startedAt && slot.finishedAt <= completedAt,
    "invalid observation timing");
    const parsed = new Map<string, ReturnType<typeof parseFeed>>();
    const seen = new Set<string>();
    for (const feed of slot.feeds) {
      const pilot = sources.find(({ source }) => source.id === feed.sourceId);
      requireEvidence(pilot && feed.requestUrl === pilot.source.url && !seen.has(feed.sourceId), "unknown or repeated feed");
      seen.add(feed.sourceId);
      const bytes = feed.bodySha256 ? await body(feed) : Buffer.alloc(0);
      if (!eligible(feed, slot)) continue;
      const prior = baselines.get(feed.sourceId);
      requireEvidence(feed.finalUrl === feed.requestUrl, "recorded feed URL differs");
      if (feed.status === 304) {
        requireEvidence(prior && prior.digest === feed.priorBodySha256 && !feed.bodySha256 &&
          (prior.validators.etag || prior.validators.lastModified), "304 has no matching parsed baseline");
      }
      requireEvidence(isDeepStrictEqual(conditionalHeaders(feed.requestedValidators),
        conditionalHeaders(prior?.validators)), "recorded conditional request differs from the baseline");
      if (feed.status === 200) {
        requireEvidence(feed.bodySha256, "missing recorded body");
        try { parsed.set(feed.sourceId, parseFeed(bytes)); }
        catch (error) {
          if (feed.reason !== "feed-malformed") throw error;
          baselines.delete(feed.sourceId);
        }
        if (parsed.has(feed.sourceId)) baselines.set(feed.sourceId, { digest: feed.bodySha256, validators: feed.validators ?? {} });
      } else {
        requireEvidence(feed.status === 304 && prior, "unsupported publisher response");
        baselines.set(feed.sourceId, { digest: prior.digest, validators: {
          etag: feed.validators?.etag ?? prior.validators.etag,
          lastModified: feed.validators?.lastModified ?? prior.validators.lastModified,
        } });
      }
      feeds.set(feed.requestUrl, { receipt: feed, body: bytes, status: feed.status });
    }
    for (const sample of slot.cohort) {
      const pilot = sources.find(({ source }) => source.id === sample.sourceId);
      const sourceFeed = pilot && feeds.get(pilot.source.url);
      requireEvidence(pilot && sample.article.requestUrl === sample.candidateUrl &&
        !cohort.some(row => row.url === sample.candidateUrl), "unknown or repeated cohort entry");
      const row: Sample = { sourceId: sample.sourceId, url: sample.candidateUrl, feedDigest: sample.feedBodySha256 };
      cohort.push(row);
      const articleBytes = sample.article.bodySha256 ? await body(sample.article) : undefined;
      const imageBytes = sample.image?.bodySha256 ? await body(sample.image) : undefined;
      const observedImage = sample.image && eligible(sample.image, slot) ? sample.image : undefined;
      if (!eligible(sample.article, slot)) { row.hold = "article-unavailable"; continue; }
      if (!sourceFeed) { row.hold = "source-feed-unavailable"; continue; }
      requireEvidence(sourceFeed.receipt.bodySha256 === sample.feedBodySha256 &&
        parsed.get(sample.sourceId)?.some(item => normalizeArticleUrl(item.url, pilot, new URL(pilot.source.url))?.href === sample.candidateUrl),
      "article does not match its parsed source feed");
      requireEvidence(sample.article.status === 200 && articleBytes && sample.article.finalUrl === row.url,
        "article route or response differs");
      row.article = { receipt: sample.article, body: articleBytes, status: 200 };
      const original = extractArticle(articleBytes, new URL(row.url), pilot);
      if (original.kind === "hold") { row.hold = original.reason; continue; }
      row.original = original.original;
      const [lead] = publisherCandidates(original.original, sample.sourceId);
      if (!lead || !observedImage || !imageBytes) {
        row.hold = lead ? "credited-lead-unavailable" : "no-credited-lead";
        continue;
      }
      requireEvidence(observedImage.status === 200 && observedImage.requestUrl === lead.assetUrl &&
        observedImage.finalUrl === lead.assetUrl && sample.credit === lead.credit, "image does not match the extracted credit");
      let publicUrl: string | undefined;
      try { publicUrl = publicProvenanceUrl(lead.assetUrl); } catch { /* Treat unsafe provenance as a hold. */ }
      const scope = imageFetchScope(pilot, { paths: pilot.source.hostPaths ?? [] }, lead.assetUrl);
      if (publicUrl !== lead.assetUrl || !permitted(new URL(lead.assetUrl), scope)) { row.hold = "image-provenance"; continue; }
      if ((await fingerprintRaster(imageBytes)).status !== "ok") { row.hold = "image-decode"; continue; }
      row.image = { receipt: observedImage, body: imageBytes, status: 200 };
    }
  }
  requireEvidence(bodyFiles.length === bodies.size, "unreferenced archive bodies");

  function transport(slot: number | (() => number), samples: readonly Sample[] = []) {
    const assets = new Map(samples.flatMap(sample => [sample.article, sample.image]
      .filter((route): route is Route => !!route).map(route => [route.receipt.requestUrl, route])));
    const hosts = new Set([...sources.map(pilot => pilot.source.url), ...assets.keys()].map(url => new URL(url).hostname));
    const requests: string[] = [], denied: string[] = [];
    const dispatch: Dispatch = async ({ url, method, headers }) => {
      const deny = (detail: string) => { denied.push(url.href); throw new Error(detail); };
      if (method || headers.authorization) deny("unexpected offline request method or authorization");
      // The recorder stores publisher receipts. Its robots responses are not part of the archive.
      if (url.href === url.origin + "/robots.txt" && hosts.has(url.hostname)) {
        return { status: 200, headers: { "content-type": "text/plain" }, body: Readable.from([Buffer.from("User-agent: *\nAllow: /\n")]) };
      }
      const route = slots[typeof slot === "number" ? slot : slot()]?.feeds.get(url.href) ?? assets.get(url.href);
      if (!route) return deny("no recorded response for offline request");
      const actual = { etag: headers["if-none-match"], modified: headers["if-modified-since"] };
      if (!isDeepStrictEqual(actual, conditionalHeaders(route.receipt.requestedValidators))) {
        return deny("offline conditional request differs");
      }
      requests.push(url.href);
      const validators = conditionalHeaders(route.receipt.validators);
      return { status: route.status, headers: {
        "content-type": route.receipt.mime, etag: validators.etag, "last-modified": validators.modified,
      }, body: Readable.from(route.body.length ? [route.body] : []) };
    };
    return { dispatch, resolve: async (host: string) => {
      if (hosts.has(host)) return ["93.184.216.34"];
      denied.push(host);
      throw new Error("unrecorded host in offline replay");
    }, requests, denied };
  }
  return { slots, cohort, diagnostics, archiveBytes, bodyCount: bodies.size, transport };
}
