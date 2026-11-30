import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices, expect } from "@playwright/test";
import { startReview } from "../../worker/editorial-review/server";

async function verifyMobile() {
  const directory = await mkdtemp(join(tmpdir(), "dobrovinky-editorial-mobile-"));
  const dbPath = join(directory, "ratings.sqlite");
  const corpusPath = join(directory, "stories.json");
  const wrap = "An origami garden gives people a place to learn a new craft and meet their neighbours.";
  const stories = ["Origami garden opens downtown", "Origami garden welcomes visitors", "Origami garden adds art classes"].map((title, index) => ({
    id: `mobile-story-${index}`, title, kind: index === 0 ? "brief" : "article",
    body: Array.from({ length: 9 }, (_, i) => `${wrap} This is paragraph ${i + 1}.`),
    url: `https://example.org/mobile-${index}`, publisher: "Example publisher", language: "en",
    tags: ["craft", "design"], discoveryUrl: "https://example.org/discovery",
    ...(index === 0 ? { publishedAt: "2026-11-24", discoveredAt: "2026-11-28T13:20:15.000Z" } : {}),
  }));
  const reason = "Worth a second look. <img src=x>";
  let review: Awaited<ReturnType<typeof startReview>> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

  try {
    await writeFile(corpusPath, JSON.stringify(stories));
    review = await startReview({ dbPath, corpusPath, port: 0 });
    browser = await chromium.launch();
    const context = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on("pageerror", error => pageErrors.push(error.message));

    for (const width of [360, 375, 390, 412, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(review.origin);
      await expect(page.getByText("Review brief")).toBeVisible();
      await expect(page.getByText("Published 24 Nov 2026")).toBeVisible();
      await expect(page.getByText("Shared 28 Nov 2026")).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(stories[0].title);
      await expect(page.getByRole("link", { name: "Read original" })).toHaveAttribute("href", stories[0].url);
      await expect(page.locator("article p").last()).toContainText("paragraph 9");
      await page.getByRole("link", { name: "Rate story" }).tap();
      const buttons = page.getByRole("group", { name: "Save a score from zero to five" }).getByRole("button");
      await expect(buttons).toHaveText(["0Bad", "1Poor", "2Weak", "3Good", "4Great", "5Amazing"]);
      for (const button of await buttons.all()) {
        const box = await button.boundingBox();
        expect(box?.width).toBeGreaterThanOrEqual(44);
        expect(box?.height).toBeGreaterThanOrEqual(44);
      }
      expect(await page.locator("body").evaluate(body => body.scrollWidth)).toBeLessThanOrEqual(width);
    }

    await page.getByRole("link", { name: "Skip for now" }).tap();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(stories[1].title);
    await expect(page.getByText("0 of 3 reviewed")).toBeVisible();
    await page.getByRole("link", { name: "Review", exact: true }).tap();
    await page.getByRole("link", { name: "Rate story" }).tap();
    await page.getByRole("button", { name: "0 Bad" }).tap();
    await expect(page.getByRole("status")).toContainText("Saved 0 · Bad");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(stories[1].title);
    await page.getByRole("link", { name: "Open previous story" }).tap();
    await page.getByRole("link", { name: "Edit rating" }).tap();
    await expect(page.getByText("Current rating")).toContainText("0 · Bad");
    await page.getByRole("textbox", { name: "Reason" }).fill(reason);
    await page.getByRole("button", { name: "5 Amazing" }).tap();
    await expect(page.getByRole("status")).toContainText("Saved 5 · Amazing");
    await expect(page.getByRole("textbox", { name: "Reason" })).toHaveValue(reason);

    await page.getByRole("link", { name: "Back to review" }).tap();
    const newReason = page.getByRole("textbox", { name: "Reason" });
    await newReason.focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "0 Bad" })).toBeFocused();
    for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "4 Great" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status")).toContainText("Saved 4 · Great");

    await page.getByRole("link", { name: "Taste profile" }).tap();
    await expect(page.getByRole("heading", { name: "Recurring preferences" })).toBeVisible();
    const craft = page.locator("details").filter({ has: page.locator("summary").getByText(/^craft/u) });
    await craft.locator("summary").tap();
    await expect(craft.getByText(reason, { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Recent rating notes" })).toBeVisible();
    await expect(page.locator(".notes").getByText(reason, { exact: false })).toBeVisible();
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    await expect(page.getByText("Fewer than three related ratings are available.", { exact: false })).toBeVisible();

    const exportResponse = await page.request.get(`${review.origin}/profile.json`);
    expect(await exportResponse.json()).toMatchObject({ labelCount: 2, revisionCount: 3, histogram: [0, 0, 0, 0, 1, 1] });
    expect(pageErrors).toEqual([]);

    if (process.env.DOBROVINKY_EDITORIAL_SCREENSHOT) {
      await page.goto(review.origin);
      await page.screenshot({ path: process.env.DOBROVINKY_EDITORIAL_SCREENSHOT, fullPage: true });
    }

    // Reopen with the same database and a newly reduced corpus. A prior rating keeps its readable snapshot.
    await review.close();
    review = undefined;
    await writeFile(corpusPath, JSON.stringify(stories.slice(1)));
    review = await startReview({ dbPath, corpusPath, port: 0 });
    await page.goto(`${review.origin}/rated`);
    await page.getByRole("link", { name: stories[0].title, exact: false }).tap();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(stories[0].title);
    await expect(page.getByRole("textbox", { name: "Reason" })).toHaveValue(reason);
    await expect(page.getByText("Current rating")).toContainText("5 · Amazing");
    console.log("Editorial review passed Chromium touch checks at 360, 375, 390, 412 and 430px, keyboard rating, profile evidence and persistence after restart.");
  } finally {
    await browser?.close();
    await review?.close();
    await rm(directory, { recursive: true, force: true });
  }
}

void verifyMobile().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
