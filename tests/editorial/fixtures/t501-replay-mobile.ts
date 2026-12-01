import { createHash, randomBytes } from "node:crypto";
import { renameSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { chromium, expect as browserExpect } from "@playwright/test";
import { expect } from "vitest";
import type { createReader } from "../../../lib/db/reader";
import { copyForMobileTest, nextProcess, processExit, startMobileTestServer } from "../../../scripts/test/mobile-server";
import { bucket, deliveryOrigin, foreign } from "./t501-replay";

const mobileWidths = [360, 375, 390, 412, 430];

async function loopbackPort() {
  const listener = createServer();
  await new Promise<void>((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const address = listener.address();
  await new Promise<void>((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  if (!address || typeof address === "string") throw new Error("Missing ephemeral loopback port");
  return address.port;
}

type ReplayDatabase = {
  file: string;
  media: string;
  clock: { now(): number };
};
export type Article = NonNullable<Awaited<ReturnType<ReturnType<typeof createReader>["getArticle"]>>>;

export async function verifyMobile(db: ReplayDatabase, english: Article, czech: Article) {
  const workspace = await copyForMobileTest();
  try {
    expect(await processExit(nextProcess(workspace.app, ["build", "--webpack"]))).toBe(0);
    const server = await startMobileTestServer(workspace.app, await loopbackPort(), {
      DOBROVINKY_LOCAL_DB: db.file,
      DOBROVINKY_LOCAL_FIXTURE_TIME: String(db.clock.now()),
      DOBROVINKY_CURSOR_SECRET: randomBytes(32).toString("base64url"),
      DOBROVINKY_LOCAL_MEDIA_DIR: join(db.media, bucket),
      DOBROVINKY_LOCAL_MEDIA_MANIFEST_ORIGIN: deliveryOrigin,
    });
    try {
      const paths = ["/", "/kategorie/veda", "/clanek/" + english.slug, "/clanek/" + czech.slug];
      const fetchPath = (path: string) => fetch(server.url + path);
      for (const path of paths) {
        const response = await fetchPath(path);
        expect(response.status).toBe(200);
        expect(response.headers.get("x-robots-tag")).toMatch(/noindex/);
        await response.arrayBuffer();
      }
      // A warmed primary must fail closed while unavailable and serve the same articles after recovery.
      renameSync(db.file, db.file + ".offline");
      try {
        for (const path of paths) {
          const unavailable = await fetchPath(path);
          expect(unavailable.status).toBe(503);
          const body = await unavailable.text();
          expect(body).not.toContain(english.czech.headline);
          expect(body).not.toContain(czech.czech.headline);
        }
      } finally { renameSync(db.file + ".offline", db.file); }
      for (const article of [english, czech]) {
        const detail = await fetchPath("/clanek/" + article.slug);
        expect(detail.status).toBe(200);
        expect(await detail.text()).toContain(article.czech.headline);
        const lead = article.image.renditions.find(item => item.role === "article-lead")!;
        const media = await fetchPath("/media/" + lead.digest + "/article-lead.webp");
        expect(media.headers.get("content-type")).toBe("image/webp");
        expect(createHash("sha256").update(Buffer.from(await media.arrayBuffer())).digest("hex")).toBe(lead.digest);
      }

      const browser = await chromium.launch();
      try {
        for (const width of mobileWidths) {
          const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true,
            serviceWorkers: "block" });
          try {
            const external: string[] = [];
            const requests: string[] = [];
            page.on("request", request => requests.push(request.url()));
            await page.route("**/*", route => {
              if (new URL(route.request().url()).origin === server.url) return route.continue();
              external.push(route.request().url());
              return route.abort();
            });
            const noOverflow = () => browserExpect.poll(() =>
              page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
            const view = async (path: string) => {
              expect((await page.goto(server.url + path))?.status()).toBe(200);
              await noOverflow();
            };
            for (const [path, variant, aspect] of [["/", "lead", 2 / 3], ["/kategorie/veda", "categoryLead", 9 / 16]] as const) {
              await view(path);
              const stories = page.locator("[data-story]");
              await browserExpect(stories).toHaveCount(2);
              await browserExpect(stories.locator("[data-perex]")).toHaveCount(2);
              await browserExpect(page.locator("[data-slot], [data-joke-card]")).toHaveCount(0);
              for (const article of [english, czech]) {
                const card = stories.filter({ hasText: article.czech.headline });
                await browserExpect(card.getByRole("link", { name: article.czech.headline })).toHaveAttribute("href", "/clanek/" + article.slug);
                await browserExpect(card.locator("[data-perex]")).toHaveText(article.czech.perex);
              }
              const previewsFit = await stories.locator("[data-perex]").evaluateAll(previews => previews.every(preview => {
                const rect = preview.getBoundingClientRect();
                const css = getComputedStyle(preview);
                return rect.width > 0 && rect.height > 0 && preview.scrollHeight <= rect.height + 1 &&
                  css.overflow === "visible" && ["none", ""].includes(css.webkitLineClamp);
              }));
              expect(previewsFit).toBe(true);
              const lead = page.locator(`[data-variant="${variant}"] img`);
              await lead.evaluate((image: HTMLImageElement) => image.decode());
              const bounds = await lead.boundingBox();
              expect(bounds?.width).toBe(width);
              expect(bounds?.height).toBeCloseTo(width * aspect, 1);
              if (path === "/") {
                const thumb = await page.locator('[data-variant="right"] img').boundingBox();
                expect(thumb?.width).toBe(95);
                expect(thumb?.height).toBeCloseTo(62.9, 1);
              }
            }
            await view("/clanek/" + english.slug);
            const photo = page.locator("article figure img");
            await photo.evaluate((image: HTMLImageElement) => image.decode());
            const photoUrl = await photo.getAttribute("src");
            const heading = page.locator("article h1");
            const articleText = async (version: Article["czech"]) => {
              await browserExpect(heading).toHaveText(version.headline);
              await browserExpect(heading).toHaveAttribute("lang", version.language);
              await browserExpect(page.locator("article [data-perex]")).toHaveText(version.perex);
              await browserExpect(page.locator("[data-body] p")).toHaveText(version.paragraphs);
              await browserExpect(page.locator("[data-caption]")).toHaveText(version.captions.join(" · "));
              await browserExpect(photo).toHaveAttribute("src", photoUrl!);
              await noOverflow();
            };
            await browserExpect(page.getByRole("link", { name: "Přejít na zdroj článku" })).toHaveAttribute("href", foreign.url);
            await articleText(english.czech);
            await page.waitForLoadState("networkidle");
            const beforeToggle = requests.length;
            await page.getByRole("button", { name: /Originál/ }).click();
            await articleText(english.original!);
            await page.getByRole("button", { name: "Čeština" }).click();
            await articleText(english.czech);
            expect(requests).toHaveLength(beforeToggle);
            await view("/clanek/" + czech.slug);
            await browserExpect(heading).toHaveText(czech.czech.headline);
            await browserExpect(page.getByRole("group", { name: "Jazyk článku" })).toHaveCount(0);
            expect(external).toEqual([]);
          } finally { await page.context().close(); }
        }
      } finally { await browser.close(); }
    } finally { await server.stop(); }
  } finally { await workspace.cleanup(); }
}
