import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { applyImportedStories } from "../../scripts/editorial/import-store";
import { errorPage, profilePage, ratedList, ratedStory, ratingSummary, reviewQueue, reviewRatingUrl, reviewUrl } from "./pages";
import { withReviewEdition } from "./edition";
import { buildProfile, scoreStory } from "./profile";
import { maxReasonLength, openRatings, type Rating } from "./ratings";
import { loadStories, storyKey } from "./story";

const address = "127.0.0.1";
const maxFormBytes = 16_384;
const headers = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

class RequestError extends Error {
  constructor(
    readonly status: number, message: string, readonly href?: string, readonly rating?: Rating,
  ) {
    super(message);
  }
}

function revisionId(value: string | null) {
  if (value === null || !/^[1-9]\d*$/u.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

async function form(request: IncomingMessage) {
  if (request.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") {
    throw new RequestError(415, "Save ratings using the review form.");
  }
  const declaredLength = Number(request.headers["content-length"] ?? 0);
  if (declaredLength > maxFormBytes) {
    request.resume();
    throw new RequestError(413, "The rating submission is too large.");
  }
  const chunks: Buffer[] = [];
  let length = 0;
  // Preserve the connection until the error response can be sent if a chunked body is too large.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const buffer = Buffer.from(chunk);
    length += buffer.length;
    if (length > maxFormBytes) {
      request.resume();
      throw new RequestError(413, "The rating submission is too large.");
    }
    chunks.push(buffer);
  }
  const values = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
  const one = (field: string) => {
    const items = values.getAll(field);
    if (items.length !== 1) throw new RequestError(400, "The rating form is incomplete. Reopen the story and try again.");
    return items[0];
  };
  const csrf = one("csrf");
  const id = one("id");
  const hash = one("hash");
  const score = one("score");
  const reason = one("reason");
  const previous = one("previous");
  if (!id || id.length > 200 || !/^[0-9a-f]{64}$/u.test(hash) || !/^[0-5]$/u.test(score) ||
      reason.length > maxReasonLength || reason.includes("\0") || (previous !== "" && revisionId(previous) === null)) {
    throw new RequestError(400, "Choose a score from 0 to 5 and keep the reason within 1,200 characters.");
  }
  return { csrf, id, hash, score: Number(score), reason, previous: revisionId(previous) };
}

function respond(response: ServerResponse, status: number, body: string, type = "text/html; charset=utf-8") {
  response.writeHead(status, { "Content-Type": type }).end(body);
}

function redirect(response: ServerResponse, status: 302 | 303, location: string) {
  response.writeHead(status, { Location: location }).end();
}

function json(response: ServerResponse, status: number, payload: unknown) {
  return respond(response, status, JSON.stringify(payload), "application/json; charset=utf-8");
}

function inPlace(request: IncomingMessage) {
  return request.method === "POST" && request.headers.accept === "application/json";
}

export async function startReview({ dbPath, corpusPath, imports, editionPaths = [], port = 3219 }: {
  dbPath: string; corpusPath: string; imports?: string; editionPaths?: string[]; port?: number;
}) {
  if (!Number.isInteger(port) || (port !== 0 && (port < 1024 || port > 65_535))) {
    throw new Error("The review port must be an integer between 1024 and 65535.");
  }
  const [css, script] = await Promise.all([
    readFile(new URL("./review.css", import.meta.url), "utf8"),
    readFile(new URL("./review.js", import.meta.url), "utf8"),
  ]);
  const ratings = openRatings(dbPath);
  const csrf = randomBytes(32).toString("base64url");
  let host = "";
  let origin = "";

  const revision = (value: string | null) => {
    const id = revisionId(value);
    return id === null ? undefined : ratings.revision(id);
  };
  const loadCorpus = async () => {
    try {
      const stories = await loadStories(corpusPath);
      let versions = imports ? applyImportedStories(stories, imports) : stories;
      for (const path of editionPaths) versions = await withReviewEdition(versions, path);
      return versions;
    } catch (error) {
      const message = error instanceof Error && !("code" in error)
        ? error.message : "The local stories file could not be read.";
      throw new RequestError(503, message);
    }
  };

  async function handle(request: IncomingMessage, response: ServerResponse) {
    if (request.headersDistinct.host?.length !== 1 || request.headers.host !== host) {
      throw new RequestError(403, "Open this review using its loopback address.");
    }
    const target = request.url ?? "";
    if (!target.startsWith("/") || target.startsWith("//") || target.includes("\\")) {
      throw new RequestError(400, "The request address is invalid.");
    }
    const url = new URL(target, origin);
    const { pathname, searchParams: query } = url;

    if (pathname === "/rate") {
      if (request.method !== "POST") {
        response.setHeader("Allow", "POST");
        throw new RequestError(405, "Ratings are saved using the story form.");
      }
      if (request.headersDistinct.origin?.length !== 1 || request.headers.origin !== origin) {
        throw new RequestError(403, "This rating did not come from the local review page.");
      }
      const values = await form(request);
      if (values.csrf !== csrf) throw new RequestError(403, "Reopen the story before saving your score.");
      const prior = values.previous === null ? undefined : ratings.revision(values.previous);
      const from = query.get("from");
      // Old standalone forms identified a rated snapshot by its previous revision.
      const fromReview = from === "review" || (from === null && values.previous === null);
      const story = fromReview
        ? (await loadCorpus()).find(item => item.id === values.id)
        : prior?.story;
      if (!story || story.id !== values.id || story.contentHash !== values.hash) {
        throw new RequestError(409, "This story has changed. Reopen the review to see the current text.", story && reviewUrl(story));
      }
      if (!fromReview && prior?.story.hostedArticle) {
        throw new RequestError(409, "This historical rating is read-only.", `/rated?revision=${prior.revision}#rating`);
      }
      const saved = ratings.save({ story, ...values });
      if (!saved) {
        const current = ratings.latest(story.id, story.contentHash);
        const back = fromReview ? reviewRatingUrl(story) : `/rated?revision=${current?.revision ?? values.previous}#rating`;
        throw new RequestError(409, "A newer rating was saved. Check the current score before rating again.", back, current);
      }
      if (inPlace(request)) return json(response, 200, { rating: ratingSummary(saved) });
      redirect(response, 303, fromReview
        ? reviewRatingUrl(story, saved.revision)
        : `/rated?revision=${saved.revision}&saved=${saved.revision}#rating`);
      return;
    }

    if (request.method !== "GET") {
      response.setHeader("Allow", "GET");
      throw new RequestError(405, "Open the review page using a browser.");
    }
    if (pathname === "/review.css") return respond(response, 200, css, "text/css; charset=utf-8");
    if (pathname === "/review.js") return respond(response, 200, script, "text/javascript; charset=utf-8");
    if (pathname === "/robots.txt") return respond(response, 200, "User-agent: *\nDisallow: /\n", "text/plain; charset=utf-8");
    if (pathname === "/profile.json") {
      const output = JSON.stringify(buildProfile(ratings.revisions()), null, 2);
      return respond(response, 200, output, "application/json; charset=utf-8");
    }
    if (pathname === "/rated") {
      if (!query.has("revision")) {
        const versions = new Map(ratings.revisions().map(item => [storyKey(item.story), item]));
        const latestFirst = [...versions.values()].sort((a, b) => b.revision - a.revision);
        return respond(response, 200, ratedList(latestFirst));
      }
      const requested = revision(query.get("revision"));
      if (!requested) throw new RequestError(404, "That story rating could not be found.", "/rated");
      const latest = ratings.latest(requested.story.id, requested.story.contentHash) ?? requested;
      const saved = revisionId(query.get("saved")) === requested.revision;
      return respond(response, 200, ratedStory(requested, latest, csrf, saved));
    }
    if (pathname === "/profile") {
      const stories = await loadCorpus().catch(() => []);
      const story = stories.find(item => !ratings.latest(item.id, item.contentHash));
      const profile = buildProfile(ratings.revisions());
      return respond(response, 200, profilePage(profile, story, story ? scoreStory(profile, story) : undefined));
    }
    if (pathname === "/" || pathname === "/review") {
      const stories = await loadCorpus();
      const requested = query.get("story");
      if (requested !== null) {
        const story = stories.find(item => item.id === requested);
        if (!story) throw new RequestError(404, "That story is no longer in the review list.");
        return redirect(response, 302, reviewUrl(story));
      }
      const items = stories.map(story => ({ story, rating: ratings.latest(story.id, story.contentHash) }));
      const saved = revision(query.get("saved"));
      return respond(response, 200, reviewQueue({ items, saved, csrf }));
    }
    throw new RequestError(404, "That review page could not be found.");
  }

  const server = createServer({ maxHeaderSize: 8192, requestTimeout: 15_000, headersTimeout: 10_000 }, (request, response) => {
    for (const [key, value] of Object.entries(headers)) response.setHeader(key, value);
    void handle(request, response).catch((error: unknown) => {
      if (response.destroyed || response.writableEnded) return;
      if (error instanceof RequestError) {
        if (inPlace(request)) {
          json(response, error.status, { message: error.message, rating: error.rating && ratingSummary(error.rating) });
          return;
        }
        const title = error.status === 409 ? "Open the story again"
          : error.status === 404 ? "Page not found"
          : error.status === 503 ? "Stories unavailable"
          : "Request could not be completed";
        respond(response, error.status, errorPage(title, error.message, error.href));
      } else {
        console.error("Editorial review request failed", error instanceof Error ? error.name : "Unknown error");
        const message = "The save could not be confirmed. Check the current rating before trying again.";
        if (inPlace(request)) json(response, 500, { message });
        else respond(response, 500, errorPage("The review hit a problem", message));
      }
    });
  });

  try {
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => reject(error);
      server.once("error", onError);
      server.listen(port, address, () => {
        server.off("error", onError);
        host = `${address}:${(server.address() as AddressInfo).port}`;
        origin = `http://${host}`;
        resolve();
      });
    });
  } catch (error) {
    ratings.close();
    throw error;
  }

  return {
    origin,
    async close() {
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      ratings.close();
    },
  };
}
