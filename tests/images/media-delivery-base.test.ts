import { describe, expect, it } from "vitest";
import { assertDeliveryUrl, validateMediaDeliveryBase, validateMediaDeliveryOrigin } from "../../lib/db/publication";

const digest = "a".repeat(64);

describe("canonical media delivery bases", () => {
  it.each(["https://delivery.example.org", "https://delivery.example.org/dobrovinky/media"])(
    "accepts exact rendition URLs under %s", base => {
      expect(validateMediaDeliveryBase(base)).toBe(base);
      expect(() => assertDeliveryUrl(base, `${base}/${digest}/thumb.webp`, digest, "thumb")).not.toThrow();
      expect(() => assertDeliveryUrl(base, `${base}/${digest}/thumb.webp?x=1`, digest, "thumb")).toThrow();
      expect(() => assertDeliveryUrl(base, `${base}/${digest}/other.webp`, digest, "thumb")).toThrow();
    });
  it.each([
    "http://delivery.example.org", "https://user@delivery.example.org", "https://delivery.example.org/",
    "https://delivery.example.org/dobrovinky/media/", "https://delivery.example.org/a//b",
    "https://delivery.example.org/a/../b", "https://delivery.example.org/a/%2e%2e/b",
    "https://delivery.example.org/a%2fb", "https://delivery.example.org/a?x=1",
    "https://delivery.example.org/a#x", "https://DELIVERY.example.org/a",
    "https://delivery.example.org:443/a", "https://delivery.example.org/a\\b",
  ])("rejects noncanonical base %s", base => expect(() => validateMediaDeliveryBase(base)).toThrow());
  it("keeps hosted origin validation origin-only", () => {
    expect(() => validateMediaDeliveryOrigin("https://delivery.example.org/dobrovinky/media")).toThrow();
    expect(validateMediaDeliveryOrigin("https://delivery.example.org")).toBe("https://delivery.example.org");
  });
});

it.each(["https://delivery.example.org", "https://delivery.example.org/dobrovinky/media"])(
  "publishes and rebuilds real fixture projections and grants under %s", async base => {
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { DatabaseSync, backup } = await import("node:sqlite");
    const { publishedFixture } = await import("../../scripts/test/published-fixture");
    const { createReader } = await import("../../lib/db/reader");
    const { createWriter } = await import("../../lib/db/writer");
    const { createMigrator } = await import("../../lib/db/migrator");
    const directory = await mkdtemp(join(tmpdir(), "dobrovinky-media-base-"));
    const filename = join(directory, "source.sqlite"), restored = join(directory, "restored.sqlite");
    const clock = () => 1_800_000_000_000;
    try {
      const migrator = createMigrator({ kind: "local", filename }, clock);
      try { await migrator.migrate(); } finally { migrator.close(); }
      const fixture = await publishedFixture(filename, join(directory, "media"), clock, base);
      try {
        const article = await fixture.schedule("base-fixture", "news-one");
        expect(article.manifest).toHaveLength(5);
        await fixture.writer.publishReady(fixture.fence, { articleId: article.slug, expectedRevision: 1, policyVersion: "fixture" });
        const expected = article.manifest.map(r => ({ role: r.role, url: `${base}/${r.digest}/${r.role}.webp`, digest: r.digest, width: r.width, height: r.height })).sort((a, b) => a.role.localeCompare(b.role));
        const verify = async (file: string) => {
          const reader = createReader({ kind: "local", filename: file }, { clock, cursorKey: Buffer.alloc(32, 19) });
          const db = new DatabaseSync(file, { readOnly: true });
          try {
            expect((await reader.getArticle(article.slug))?.image.renditions).toEqual(expected);
            const feed = await reader.readFeed();
            expect([...feed.featured, ...feed.timeline]).toHaveLength(1);
            expect([...feed.featured, ...feed.timeline][0].image.renditions).toEqual(expected);
            expect(db.prepare("SELECT digest, role, object_key, bytes FROM public_media_grant ORDER BY role").all())
              .toEqual(article.manifest.map(r => ({ digest: r.digest, role: r.role, object_key: r.objectKey, bytes: r.bytes })).sort((a, b) => a.role.localeCompare(b.role)));
          } finally { reader.close(); db.close(); }
        };
        await verify(filename);
        const source = new DatabaseSync(filename, { readOnly: true });
        try { await backup(source, restored); } finally { source.close(); }
        const writer = createWriter({ kind: "local", filename: restored }, { clock, mediaDeliveryOrigin: base });
        try {
          const fence = await writer.claim({ job: "restore", owner: "fixture", dueAt: clock(), ttlMs: 60_000 });
          expect(fence).not.toBeNull();
          await writer.beginRestoredIncarnation(fence!);
        } finally { writer.close(); }
        await verify(restored);
      } finally { fixture.close(); }
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
