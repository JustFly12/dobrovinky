import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "@playwright/test";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { savedRedditPublisherLinks } from "../../lib/ingestion/saved-reddit";
import { saveRedditListing } from "../../scripts/editorial/reddit-capture";

const listing = "https://www.reddit.com/r/UpliftingNews/new/";
const browserTests = test.runIf(process.env.DOBROVINKY_TEST_REDDIT_CAPTURE === "1");
let browser: Browser | undefined;
let directory: string | undefined;

beforeAll(async () => {
  if (process.env.DOBROVINKY_TEST_REDDIT_CAPTURE !== "1") return;
  directory = await mkdtemp(join(tmpdir(), "dobrovinky-reddit-capture-"));
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

browserTests("saves rendered Reddit cards to a new file for the existing parser", async () => {
  const page = await browser!.newPage();
  try {
    await page.route("**/*", route => route.request().url() === listing
      ? route.fulfill({ contentType: "text/html", body: `<!doctype html><body><shreddit-feed></shreddit-feed><script>
        setTimeout(() => document.querySelector('shreddit-feed').innerHTML =
          '<shreddit-post content-href="https://example.org/a"></shreddit-post>', 100);
        </script>` })
      : route.abort());
    const destination = join(directory!, "rendered listing.html");
    await saveRedditListing(page, destination);
    expect(savedRedditPublisherLinks(await readFile(destination, "utf8"))).toEqual(["https://example.org/a"]);

    await writeFile(destination, "original file");
    await expect(saveRedditListing(page, destination)).rejects.toMatchObject({ code: "EEXIST" });
    expect(await readFile(destination, "utf8")).toBe("original file");
  } finally {
    await page.close();
  }
});

browserTests("reports Reddit's HTTP denial and leaves no snapshot", async () => {
  const page = await browser!.newPage();
  try {
    await page.route("**/*", route => route.request().url() === listing
      ? route.fulfill({ status: 403, contentType: "text/html", body: "<h1>Access denied</h1>" })
      : route.abort());
    const destination = join(directory!, "denied.html");
    await expect(saveRedditListing(page, destination)).rejects.toThrow(/HTTP 403/);
    await expect(readFile(destination)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await page.close();
  }
});

browserTests("prompts for manual verification and waits for the resulting feed", async () => {
  const page = await browser!.newPage();
  const prompt = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await page.route("**/*", route => route.request().url() === listing
      ? route.fulfill({ contentType: "text/html", body: `<!doctype html><body>
        <h1>Prove your humanity</h1><button onclick="document.body.innerHTML =
          '<shreddit-feed><shreddit-post content-href=&quot;https://example.org/b&quot;></shreddit-post></shreddit-feed>'">
        Continue</button>` })
      : route.abort());
    const destination = join(directory!, "verified.html");
    await Promise.all([
      saveRedditListing(page, destination),
      vi.waitFor(() => expect(prompt).toHaveBeenCalledWith(expect.stringMatching(/verify.*Chrome/i)), { timeout: 3_000 })
        .then(() => page.getByRole("button", { name: "Continue" }).click()),
    ]);
    expect(savedRedditPublisherLinks(await readFile(destination, "utf8"))).toEqual(["https://example.org/b"]);
  } finally {
    prompt.mockRestore();
    await page.close();
  }
});
