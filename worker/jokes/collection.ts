import { randomUUID } from "node:crypto";
import { createSafeFetch, type Dispatch, type FetchClock } from "../../lib/ingestion/fetch";
import { FetchError, httpsUrl, permitted } from "../../lib/ingestion/network-policy";
import type { Fence, SourceInput } from "../../lib/db/types";
import type { PublicationWriter } from "../../lib/db/writer";
import { acceptsJokePage, adapters, isJokeAdapter, jokeSourceId, JOKE_ADAPTER_VERSION, type JokeAdapter, type JokePage } from "./adapters";

const configRevision = 3;
const unavailable = [
  { key: "dikobraz", url: "https://dikobraz.cz/vtipy", label: "Dikobraz.cz", minimumDelayMs: 10_000 },
  { key: "pitevna", url: "https://pitevna.cz/vtipy/", label: "Pitevna.cz", minimumDelayMs: 3000 },
] as const;

export const jokeSources: readonly SourceInput[] = [
  ...Object.keys(adapters).filter(isJokeAdapter).map(key => {
    const { origin, entry, label } = adapters[key];
    return { id: jokeSourceId(key), kind: "joke" as const, adapterKey: key, adapterVersion: JOKE_ADAPTER_VERSION,
      url: origin + entry, language: "cs", attribution: label, hostPaths: [origin + "/"], revision: configRevision };
  }),
  ...unavailable.map(({ key, url, label, minimumDelayMs }) => ({
    id: jokeSourceId(key), kind: "joke" as const, adapterKey: "unavailable", adapterVersion: JOKE_ADAPTER_VERSION,
    url, language: "cs", attribution: label, minimumDelayMs, revision: configRevision,
  })),
];

export async function seedJokeSources(writer: Pick<PublicationWriter, "seedJokeSource">) {
  for (const source of jokeSources) await writer.seedJokeSource(source);
}

export async function importCachedJokePage(writer: Pick<PublicationWriter, "ingestCapturedJokePage">, fence: Fence, page: JokePage) {
  return writer.ingestCapturedJokePage(fence, page, "cached");
}

/** Explicit one-page top-up, reserved for future operator use. The scheduler never calls it. */
export async function collectJokePage(writer: PublicationWriter, fence: Fence, adapter: JokeAdapter, url: string, clock?: FetchClock,
  transport?: { dispatch: Dispatch; resolve: (hostname: string) => Promise<string[]> }) {
  const route = await writer.getJokeSource(jokeSourceId(adapter));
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
    return await writer.ingestCapturedJokePage(fence, { adapter, url: capture.url.href, body: capture.body }, "live", route.revision);
  } finally {
    // If the worker lost its fence, expiry leaves a bounded recovery path.
    await writer.releaseJokeFetch(fence, page.origin, requestId).catch(() => undefined);
  }
}
