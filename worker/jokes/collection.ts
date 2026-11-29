import { randomUUID } from "node:crypto";
import { sha256 } from "../../lib/jokes/identity";
import { createSafeFetch, type Dispatch, type FetchClock } from "../../lib/ingestion/fetch";
import { FetchError, httpsUrl, permitted } from "../../lib/ingestion/network-policy";
import type { Fence, ObservedJokeInput, SourceInput } from "../../lib/db/types";
import type { PublicationWriter } from "../../lib/db/writer";
import { acceptsJokePage, adapters, extractJokePage, isJokeAdapter, JOKE_ADAPTER_VERSION, type JokeAdapter } from "./adapters";

const sourceId = (adapter: string) => "jokes-" + adapter;
const configRevision = 2;
const unavailable = [
  { key: "dikobraz", url: "https://dikobraz.cz/vtipy", label: "Dikobraz.cz", minimumDelayMs: 10_000 },
  { key: "pitevna", url: "https://pitevna.cz/vtipy/", label: "Pitevna.cz", minimumDelayMs: 3000 },
] as const;

export const jokeSources: readonly SourceInput[] = [
  ...Object.keys(adapters).filter(isJokeAdapter).map(key => {
    const { origin, entry, label } = adapters[key];
    return { id: sourceId(key), kind: "joke" as const, adapterKey: key, adapterVersion: JOKE_ADAPTER_VERSION,
      url: origin + entry, language: "cs", attribution: label, hostPaths: [origin + "/"], revision: configRevision };
  }),
  ...unavailable.map(({ key, url, label, minimumDelayMs }) => ({
    id: sourceId(key), kind: "joke" as const, adapterKey: "unavailable", adapterVersion: JOKE_ADAPTER_VERSION,
    url, language: "cs", attribution: label, minimumDelayMs, revision: configRevision,
  })),
];

export async function seedJokeSources(writer: Pick<PublicationWriter, "putSource">) {
  for (const source of jokeSources) await writer.putSource(source);
}

export interface JokePage {
  adapter: JokeAdapter;
  url: string;
  body: Uint8Array;
  listingUrl?: string;
}

function pageObservations(page: JokePage, mode: "cached" | "live", revision: number): ObservedJokeInput[] {
  const { adapter, body } = page;
  const url = httpsUrl(page.url);
  const listing = page.listingUrl ? httpsUrl(page.listingUrl) : null;
  if (listing && (listing.origin !== url.origin || adapter !== "csvd" ||
      !/^\/kategorie\/(?:deti|skola)(?:\/page\/[1-9]\d*)?\/$/.test(listing.pathname) || listing.search)) {
    throw new Error("Invalid joke listing provenance");
  }
  const captureDigest = sha256(body);
  return extractJokePage(adapter, url.href, body).map(card => {
    const digest = sha256(card.text);
    const provenance = JSON.stringify({ adapter: JOKE_ADAPTER_VERSION, mode, pageUrl: url.href, listingUrl: listing?.href ?? null,
      externalId: card.externalId, ordinal: card.ordinal, captureDigest });
    return {
      id: "joke-" + digest, sourceId: sourceId(adapter), itemKey: card.externalId ?? `${url.href}#item-${card.ordinal}`,
      label: adapters[adapter].label, attributionUrl: card.attributionUrl, text: card.text, provenance,
      expectedSourceRevision: revision,
    };
  });
}

export async function importCachedJokePage(writer: Pick<PublicationWriter, "getJokeSource" | "ingestJokePage">, fence: Fence, page: JokePage) {
  const route = await writer.getJokeSource(sourceId(page.adapter), false);
  if (!route || route.adapterKey !== page.adapter || route.adapterVersion !== JOKE_ADAPTER_VERSION) throw new Error("Joke route is unavailable");
  return writer.ingestJokePage(fence, pageObservations(page, "cached", route.revision), "cached");
}

/** Explicit one-page top-up, reserved for future operator use. The scheduler never calls it. */
export async function collectJokePage(writer: PublicationWriter, fence: Fence, adapter: JokeAdapter, url: string, clock?: FetchClock,
  transport?: { dispatch: Dispatch; resolve: (hostname: string) => Promise<string[]> }) {
  const route = await writer.getJokeSource(sourceId(adapter));
  if (!route || route.adapterKey !== adapter || route.adapterVersion !== JOKE_ADAPTER_VERSION) throw new Error("Joke route is disabled or unavailable");
  const page = httpsUrl(url);
  const scope = { paths: route.hostPaths, minimumDelayMs: route.minimumDelayMs, robotsException: route.robotsException,
    allows: (candidate: URL) => acceptsJokePage(adapter, candidate) };
  if (!permitted(page, scope) || !scope.allows(page)) throw new FetchError("route-denied");
  const requestId = randomUUID();
  const busy = await writer.acquireJokeFetch(fence, page.origin, requestId);
  if (busy) throw new FetchError(busy.reason, busy.retryAt);

  try {
    const safeFetch = createSafeFetch({
      ...transport, clock, backoffHttpFailures: true,
      journal: {
        read: origin => writer.getIngestionOrigin(origin),
        start: (origin, delay) => writer.beginIngestionRequest(fence, origin, delay,
          { sourceId: route.id, revision: route.revision, jokeAdmissionId: requestId }),
        finish: (origin, retryAt) => writer.finishIngestionRequest(fence, origin, retryAt),
        readRobots: writer.getLatestIngestionRobots,
        cacheRobots: (origin, text) => writer.cacheIngestionRobots(fence, origin, text),
      },
    });
    const capture = await safeFetch(page.href, "article", scope);
    const inputs = pageObservations({ adapter, url: capture.url.href, body: capture.body }, "live", route.revision);
    return await writer.ingestJokePage(fence, inputs, "live");
  } finally {
    // If the worker lost its fence, expiry leaves a bounded recovery path.
    await writer.releaseJokeFetch(fence, page.origin, requestId).catch(() => undefined);
  }
}
