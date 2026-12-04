import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pollIntervalMs } from "../../lib/ingestion/fetch";
import { pilots } from "../../lib/ingestion/sources";
import { loadRecordedWindow } from "./fixtures/t501-window";

const pilot = pilots[0];
const url = pilot.source.url;
const startsAt = Date.parse("2026-12-03T22:02:52.340Z");
const endsAt = startsAt + 2 * pollIntervalMs;
const xml = Buffer.from("<rss version=\"2.0\"><channel><title>Fixture</title></channel></rss>");
const validators = { etag: '"fixture"' };

function fixture(options: { malformed?: boolean; late?: boolean; preflight?: boolean } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "dobrovinky-t501-window-"));
  const body = options.malformed ? Buffer.from("<rss>") : xml;
  const sha = createHash("sha256").update(body).digest("hex");
  const storedPath = join(directory, "bodies", sha);
  mkdirSync(join(directory, "bodies"));
  writeFileSync(storedPath, body);
  const session = { schemaVersion: 1, startsAt, endsAt, requestedSlots: 2, intervalMs: pollIntervalMs };
  const first = { sourceId: pilot.source.id, requestUrl: url, status: 200, finalUrl: url,
    startedAt: startsAt, finishedAt: startsAt + 5, mime: "application/rss+xml", validators,
    bodySha256: sha, bytes: body.length, ...(options.malformed ? { reason: "feed-malformed" } : {}) };
  const secondAt = startsAt + pollIntervalMs;
  const second = { sourceId: pilot.source.id, requestUrl: url, status: 304, startedAt: secondAt,
    finishedAt: options.late ? endsAt : secondAt + 5, requestedValidators: validators,
    ...(options.preflight ? { reason: "http-304" } : { finalUrl: url, validators, priorBodySha256: sha }) };
  const slots = [first, second].map((feed, index) => ({ index, plannedAt: startsAt + index * pollIntervalMs,
    startedAt: feed.startedAt, finishedAt: feed.finishedAt, outcome: "observed", feeds: [feed], cohort: [] }));
  const save = (name: string, value: unknown) => writeFileSync(join(directory, name), JSON.stringify(value));
  save("session.json", { ...session, sources: [{ id: pilot.source.id, url }] });
  save("manifest.json", { ...session, completedAt: endsAt, slots });
  slots.forEach((slot, index) => save(`slot-00${index}.json`, slot));
  return { storedPath, load: () => loadRecordedWindow(directory, { startsAt, slots: 2, sources: [pilot] }),
    cleanup: () => rmSync(directory, { force: true, recursive: true }) };
}

describe("T-501 recorded-window playback", () => {
  it("rejects a same-size changed body", async () => {
    const archive = fixture();
    try {
      writeFileSync(archive.storedPath, Buffer.alloc(xml.length));
      await expect(archive.load()).rejects.toThrow("digest or size");
    } finally { archive.cleanup(); }
  });

  it("rejects a missing referenced body", async () => {
    const archive = fixture();
    try {
      unlinkSync(archive.storedPath);
      await expect(archive.load()).rejects.toThrow("missing recorded body");
    } finally { archive.cleanup(); }
  });

  it("serves only the current slot and verifies the conditional request", async () => {
    const archive = fixture();
    try {
      const replay = await archive.load();
      const network = replay.transport(1);
      const dispatch = (href: string, headers = {}) => network.dispatch({
        url: new URL(href), address: "93.184.216.34", signal: new AbortController().signal, headers,
      });
      await expect(dispatch(url, { "if-none-match": validators.etag })).resolves.toMatchObject({ status: 304 });
      await expect(dispatch(url)).rejects.toThrow("conditional request");
      await expect(dispatch("https://example.org/unrecorded")).rejects.toThrow("no recorded response");
      await expect(network.resolve("example.org")).rejects.toThrow("unrecorded host");
    } finally { archive.cleanup(); }
  });

  it("requires a successfully parsed prior feed for 304", async () => {
    const archive = fixture({ malformed: true });
    try {
      await expect(archive.load()).rejects.toThrow("parsed baseline");
    } finally { archive.cleanup(); }
  });

  it.each([{ late: true }, { preflight: true }])("excludes out-of-window and preflight statuses (%j)", async options => {
    const archive = fixture(options);
    try {
      const replay = await archive.load();
      expect(replay.diagnostics).toHaveLength(1);
      expect(replay.slots[1].feeds.size).toBe(0);
    } finally { archive.cleanup(); }
  });
});
