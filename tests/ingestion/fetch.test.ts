import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { createSafeFetch, type Dispatch } from "../../lib/ingestion/fetch";

const origin = "https://publisher.example";
const scope = { paths: [origin + "/feed", origin + "/story/", "https://cdn.example/public/"] };
const bytes = (value: string) => Buffer.from(value);
function fixture(respond: Dispatch, resolve = async () => ["93.184.216.34"]) {
  let now = 0;
  const starts: Array<[number, string, string]> = [];
  const fetch = createSafeFetch({
    resolve, clock: { now: () => now, sleep: async ms => { now += ms; } },
    dispatch: req => {
      starts.push([now, req.url.href, req.address]);
      return respond(req);
    },
  });
  return { fetch, starts };
}
const response = (status: number, headers: Record<string, string> = {}, body = bytes("")) =>
  Promise.resolve({ status, headers, body: (async function* () { yield body; })() });

describe("single outbound fetch boundary", () => {
  it("pins validated DNS and refuses a mixed public/private answer before any dispatch", async () => {
    const mixed = fixture(() => response(200), async () => ["93.184.216.34", "::ffff:127.0.0.1"]);
    await expect(mixed.fetch(origin + "/feed", "feed", scope)).rejects.toMatchObject({ reason: "dns-address" });
    expect(mixed.starts).toEqual([]);
  });

  it("rechecks robots at redirects, including path restrictions and crawl delay", async () => {
    const { fetch, starts } = fixture(({ url }) => {
      if (url.pathname === "/robots.txt") return response(200, { "content-type": "text/plain" }, bytes(
        url.origin === origin ? "User-agent: *\nCrawl-delay: 7" : "User-agent: *\nDisallow: /public/hidden",
      ));
      return response(302, { location: "https://cdn.example/public/hidden" });
    });
    await expect(fetch(origin + "/feed", "feed", scope)).rejects.toMatchObject({ reason: "robots-denied" });
    expect(starts).toEqual([
      [0, origin + "/robots.txt", "93.184.216.34"],
      [7000, origin + "/feed", "93.184.216.34"],
      [7000, "https://cdn.example/robots.txt", "93.184.216.34"],
    ]);
  });

  it("bounds decoded bytes and reads Retry-After for a deferred source", async () => {
    const { fetch } = fixture(({ url }) => {
      if (url.pathname === "/robots.txt") return response(200, { "content-type": "text/plain" });
      if (url.pathname === "/feed") return response(503, { "retry-after": "200000" });
      return response(200, { "content-type": "text/html", "content-encoding": "gzip" }, gzipSync(Buffer.alloc(4_000_001)));
    });
    await expect(fetch(origin + "/feed", "feed", scope)).rejects.toMatchObject({ reason: "http-503", retryAt: 200_003_000 });
    await expect(fetch(origin + "/story/one", "article", scope)).rejects.toMatchObject({ reason: "origin-backoff" });
    const bomb = fixture(({ url }) => url.pathname === "/robots.txt" ? response(200, { "content-type": "text/plain" })
      : response(200, { "content-type": "text/html", "content-encoding": "gzip" }, gzipSync(Buffer.alloc(4_000_001))));
    await expect(bomb.fetch(origin + "/story/one", "article", scope)).rejects.toMatchObject({ reason: "byte-limit" });
  });
});

it("rejects unexpected redirect scopes, downgrades, and IPv6 special-use destinations", async () => {
  for (const location of ["http://publisher.example/feed", "https://user@publisher.example/feed",
    "https://cdn.example/private", "https://127.0.0.1/story/a", "https://publisher.example:444/feed"]) {
    const { fetch, starts } = fixture(({ url }) => url.pathname === "/robots.txt"
      ? response(200, { "content-type": "text/plain" }) : response(302, { location }));
    await expect(fetch(origin + "/feed", "feed", scope)).rejects.toMatchObject({ reason: /url-invalid|route-denied/ });
    expect(starts).toHaveLength(2);
  }
  for (const address of ["2001:db8::1", "fe80::1234", "fc00::1", "203.0.113.7", "100.64.0.1"]) {
    const { fetch, starts } = fixture(() => response(500), async () => [address]);
    await expect(fetch(origin + "/feed", "feed", scope)).rejects.toMatchObject({ reason: "dns-address" });
    expect(starts).toEqual([]);
  }
});

it("scopes a recorded robots exception to one exact path and rejects an unavailable policy", async () => {
  const { fetch, starts } = fixture(({ url }) => url.pathname === "/robots.txt" ? response(403)
    : response(200, { "content-type": "text/html" }, bytes("ordinary page")));
  const exception = { origin, path: "/story/allowed", at: 10, reason: "test-fixture" };
  expect((await fetch(origin + "/story/allowed", "article", { ...scope, robotsException: exception })).body.toString()).toBe("ordinary page");
  await expect(fetch(origin + "/story/another", "article", { ...scope, robotsException: exception }))
    .rejects.toMatchObject({ reason: "robots-unavailable" });
  expect(starts.map(([, url]) => url)).toEqual([origin + "/story/allowed", origin + "/robots.txt"]);
});

it("allows only robots redirect paths authorized by the configured scope", async () => {
  const policy = origin + "/policy/robots.txt";
  const feed = origin + "/feed";
  const gateway = () => fixture(({ url }) => {
    if (url.pathname === "/robots.txt") return response(302, { location: policy });
    if (url.href === policy) return response(200, { "content-type": "text/plain" });
    return response(200, { "content-type": "text/xml" }, bytes("<rss><channel/></rss>"));
  });

  const denied = gateway();
  await expect(denied.fetch(feed, "feed", { paths: [feed] })).rejects.toMatchObject({ reason: "robots-unavailable" });
  expect(denied.starts.map(([, url]) => url)).toEqual([origin + "/robots.txt"]);

  const allowed = gateway();
  await expect(allowed.fetch(feed, "feed", { paths: [feed, policy], allows: url => url.href === feed }))
    .resolves.toMatchObject({ status: 200 });
  expect(allowed.starts.map(([, url]) => url)).toEqual([origin + "/robots.txt", policy, feed]);
});
