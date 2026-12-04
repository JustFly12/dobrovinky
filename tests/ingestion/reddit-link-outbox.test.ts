import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { uploadedLinkBatchLimit } from "../../lib/ingestion/sources";
import { stageRedditLinks } from "../../scripts/editorial/reddit-link-outbox";

it("queues each canonical publisher URL once across saved pages", () => {
  const outbox = mkdtempSync(join(tmpdir(), "dobrovinky-reddit-outbox-"));
  try {
    const first = "https://publisher.example/first";
    const second = "https://publisher.example/second";
    const initial = stageRedditLinks(outbox, [first, first + "?utm_source=feed"]);
    expect(initial.newLinks).toBe(1);
    expect(initial.batches).toHaveLength(1);
    expect(JSON.parse(readFileSync(initial.batches[0], "utf8"))).toEqual([first]);

    unlinkSync(initial.batches[0]);
    const next = stageRedditLinks(outbox, ["http://publisher.example/first?utm_campaign=new", second]);
    expect(next.newLinks).toBe(1);
    expect(next.batches).toHaveLength(1);
    expect(JSON.parse(readFileSync(next.batches[0], "utf8"))).toEqual([second]);
    expect(stageRedditLinks(outbox, [first, second])).toEqual({ newLinks: 0, batches: [] });
    expect(readdirSync(outbox).filter(name => name.endsWith(".json"))).toHaveLength(1);
  } finally { rmSync(outbox, { recursive: true, force: true }); }
});

it("recreates an unexported batch after a file write fails", () => {
  const outbox = mkdtempSync(join(tmpdir(), "dobrovinky-reddit-outbox-"));
  const link = "https://publisher.example/story";
  const payload = JSON.stringify([link], null, 2) + "\n";
  const id = createHash("sha256").update(payload).digest("hex");
  const destination = join(outbox, `publisher-links-${id}.json`);
  try {
    mkdirSync(destination);
    expect(() => stageRedditLinks(outbox, [link])).toThrow();
    rmdirSync(destination);
    expect(stageRedditLinks(outbox, [])).toEqual({ newLinks: 0, batches: [destination] });
    expect(readFileSync(destination, "utf8")).toBe(payload);
    expect(stageRedditLinks(outbox, [])).toEqual({ newLinks: 0, batches: [] });
  } finally { rmSync(outbox, { recursive: true, force: true }); }
});

it("divides large snapshots into batches accepted by the worker", () => {
  const outbox = mkdtempSync(join(tmpdir(), "dobrovinky-reddit-outbox-"));
  const urls = Array.from({ length: uploadedLinkBatchLimit + 1 }, (_, index) => "https://publisher.example/story/" + index);
  try {
    const { newLinks, batches } = stageRedditLinks(outbox, urls);
    expect(newLinks).toBe(urls.length);
    expect(batches).toHaveLength(2);
    const contents = batches.map(file => JSON.parse(readFileSync(file, "utf8")) as string[]);
    expect(contents.map(links => links.length)).toEqual([uploadedLinkBatchLimit, 1]);
    expect(contents.flat()).toEqual(urls);
  } finally { rmSync(outbox, { recursive: true, force: true }); }
});
