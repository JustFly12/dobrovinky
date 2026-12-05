import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { expect, test } from "vitest";
import { savedRedditPublisherLinks } from "../../lib/ingestion/saved-reddit";

const fixtureOrigin = "https://www.reddit.com";
const listing = `${fixtureOrigin}/r/UpliftingNews/new/`;
const extensionPath = resolve("extensions/dobrovinky-reddit");

test.runIf(process.env.DOBROVINKY_TEST_REDDIT_CAPTURE === "1")(
  "exports parser-compatible HTML from the active Reddit feed and rejects other pages",
  { timeout: 20_000 },
  async () => {
    await readFile(join(extensionPath, "manifest.json"));
    const directory = await mkdtemp(join(tmpdir(), "dobrovinky-reddit-extension-"));
    try {
      const profile = join(directory, "profile");
      const filesDir = join(directory, "downloads");
      await mkdir(join(profile, "Default"), { recursive: true });
      await mkdir(filesDir);
      await writeFile(join(profile, "Default", "Preferences"), JSON.stringify({
        download: { default_directory: filesDir, prompt_for_download: false },
      }));
      const context = await chromium.launchPersistentContext(profile, {
        channel: "chromium",
        args: [
          `--disable-extensions-except=${extensionPath}`,
          `--load-extension=${extensionPath}`,
          "--enable-unsafe-extension-debugging",
        ],
      });
      try {
        const fixture = `<p>Private account markup</p>
          <shreddit-post content-href="https://example.org/outside-feed"></shreddit-post>
          <shreddit-feed>
            <shreddit-post content-href="https://example.org/a?x=1&amp;y=2"></shreddit-post>
            <shreddit-post content-href="https://www.reddit.com/gallery/example"></shreddit-post>
            <shreddit-post content-href="https://example.org/b"></shreddit-post>
          </shreddit-feed>`;
        await context.route("https://**/*", route => route.request().isNavigationRequest()
          ? route.fulfill({ contentType: "text/html", body: route.request().url().endsWith("?empty") ? "<h1>Prove your humanity</h1>" : fixture })
          : route.abort());
        const page = context.pages()[0];
        const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker", { timeout: 5_000 });
        const id = new URL(worker.url()).hostname;
        const browserCdp = await context.browser()!.newBrowserCDPSession();
        const { targetInfos: [{ targetId }] } = await browserCdp.send("Target.getTargets", { filter: [{ type: "tab" }] });
        await browserCdp.send("Browser.setDownloadBehavior", { behavior: "default" });

        const trigger = () => browserCdp.send("Extensions.triggerAction", { id, targetId });
        const status = () => worker.evaluate(async () => {
          const api = (globalThis as unknown as { chrome: {
            tabs: { query(query: { active: boolean }): Promise<{ id: number }[]> };
            action: { getTitle(options: { tabId: number }): Promise<string> };
          } }).chrome;
          const [tab] = await api.tabs.query({ active: true });
          return api.action.getTitle({ tabId: tab.id });
        });

        await page.goto(listing);
        await status();
        await trigger();
        await expect.poll(status).toMatch(/HTML download started/);
        await expect.poll(async () => (await readdir(filesDir)).filter(name => name.endsWith(".html"))).toHaveLength(1);
        const filenames = await readdir(filesDir);
        expect(filenames).toHaveLength(1);
        expect(filenames[0]).toMatch(/^upliftingnews-.+\.html$/);
        const snapshot = await readFile(join(filesDir, filenames[0]), "utf8");
        expect(savedRedditPublisherLinks(snapshot)).toEqual(["https://example.org/a?x=1&y=2", "https://example.org/b"]);
        expect(snapshot).not.toContain("Private account markup");
        expect(snapshot).not.toContain("outside-feed");

        await page.goto(`${listing}?empty`);
        await trigger();
        await expect.poll(status).toMatch(/No feed cards found/);
        await page.goto(`${fixtureOrigin}/r/OtherCommunity/`);
        await trigger();
        await expect.poll(status).toMatch(/Open the r\/UpliftingNews feed/);
        expect(await readdir(filesDir)).toEqual(filenames);

        const options = await context.newPage();
        await options.goto(`chrome-extension://${id}/options.html`);
        const credential = options.getByLabel("Upload token");
        await credential.fill("a".repeat(64));
        await options.getByRole("button", { name: "Save for this session" }).click();
        await expect.poll(() => options.getByRole("status").textContent()).toMatch(/Token saved/);
        expect(await credential.inputValue()).toBe("");
        const stored = () => worker.evaluate(async () => {
          const api = (globalThis as unknown as { chrome: { storage: {
            session: { get(key: string): Promise<{ uploadToken?: string }> };
          } } }).chrome;
          return (await api.storage.session.get("uploadToken")).uploadToken;
        });
        expect(await stored()).toBe("a".repeat(64));
        await options.getByRole("button", { name: "Clear token" }).click();
        await expect.poll(stored).toBeUndefined();
      } finally {
        await context.close();
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
);
