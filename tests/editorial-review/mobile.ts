import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices, expect } from "@playwright/test";
import { startReview } from "../../worker/editorial-review/server";
import { loadStories } from "../../worker/editorial-review/story";

const gristUrl = "https://grist.org/energy/the-world-doesnt-need-solar-or-wind-it-needs-solar-and-wind/";

async function verifyMobile() {
  const directory = await mkdtemp(join(tmpdir(), "dobrovinky-editorial-mobile-"));
  const dbPath = join(directory, "ratings.sqlite");
  const corpusPath = join(directory, "stories.json");
  const wrap = "An origami garden gives people a place to learn a new craft and meet their neighbours.";
  const stories = Array.from({ length: 50 }, (_, index) => ({
    id: `mobile-story-${index}`, title: `Origami garden story ${index}`, kind: index === 0 ? "brief" : "article",
    body: Array.from({ length: 9 }, (_, i) => `${wrap} Paragraph ${i + 1} of story ${index}.`),
    url: `https://example.org/mobile-${index}`, publisher: "Example publisher", language: "en",
    tags: ["craft", "design"], discoveryUrl: "https://example.org/discovery",
    ...(index === 0 ? { publishedAt: "2026-11-24", discoveredAt: "2026-11-28T13:20:15.000Z" } : {}),
    ...(index === 1 ? {
      intro: wrap, byline: "Reporter",
      topCredit: { label: "Example source credit", url: "https://example.org/credit" },
      endCredit: { label: "Example end credit", url: "https://example.org/terms" },
      bodyLinks: [{ paragraph: 0, start: 0, end: 2, url: "https://example.org/reference" }],
    } : {}),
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
    const cards = page.getByRole("article");
    const first = cards.nth(0);
    const second = cards.nth(1);
    const third = cards.nth(2);

    for (const width of [360, 375, 390, 412, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(review.origin);
      await expect(cards).toHaveCount(50);
      await expect(first.getByText("Review brief")).toBeVisible();
      await expect(first.getByText("Published 24 Nov 2026")).toBeVisible();
      await expect(first.getByText("Shared 28 Nov 2026")).toBeVisible();
      await expect(first.getByRole("link", { name: "Read original" })).toHaveAttribute("href", stories[0].url);
      await expect(first.getByRole("list", { name: "Story tags" })).toHaveText("craftdesign");
      await expect(first.locator(".article-intro")).toHaveCount(0);
      await expect(second.locator("h2 + .article-intro")).toHaveText(wrap);
      await expect(second.locator(".article-intro + .byline")).toBeVisible();
      await expect(second.locator(".article-intro")).toHaveCSS("font-weight", "650");
      await expect(second.locator(".byline a")).toHaveAttribute("href", stories[1].url);
      await expect(second.locator(".article-body a").first()).toHaveText("An");
      await expect(second.locator(".end-credit a")).toHaveText("Example end credit");
      await expect(cards.last().locator(".article-body p").last()).toContainText("Paragraph 9 of story 49.");
      const buttons = first.getByRole("group", { name: "Save a score from zero to five" }).getByRole("button");
      await expect(buttons).toHaveText(["0Bad", "1Poor", "2Weak", "3Good", "4Great", "5Amazing"]);
      const boxes = await buttons.evaluateAll(elements => elements.map(element => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height, fitsLabel: element.scrollWidth <= element.clientWidth };
      }));
      expect(new Set(boxes.map(box => box.y)).size).toBe(1);
      expect(boxes.every(box => box.x >= 0 && box.x + box.width <= width
        && box.width >= 44 && box.height >= 44 && box.fitsLabel)).toBe(true);
      expect(await page.locator("body").evaluate(body => body.scrollWidth)).toBeLessThanOrEqual(width);
    }

    await page.goto(`${review.origin}/review?story=${stories[49].id}`);
    await expect(cards.last().getByRole("heading", { name: stories[49].title })).toBeInViewport();
    await expect(cards).toHaveCount(50);
    await page.goto(`${review.origin}/review`);

    await second.getByRole("textbox", { name: "Reason" }).fill("This draft belongs to the next story.");
    await first.getByRole("textbox", { name: "Reason" }).fill(reason);
    const zero = first.getByRole("button", { name: "0 Bad" });
    await zero.scrollIntoViewIfNeeded();
    const originalScroll = await page.evaluate(() => window.scrollY);
    let releaseFirst!: () => void;
    let firstCommitted!: () => void;
    const holdFirst = new Promise<void>(resolve => { releaseFirst = resolve; });
    const commitFirst = new Promise<void>(resolve => { firstCommitted = resolve; });
    await page.route("**/rate?from=review", async route => {
      if (new URLSearchParams(route.request().postData() ?? "").get("id") !== stories[0].id) {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      firstCommitted();
      await holdFirst;
      await route.fulfill({ response });
    });

    await zero.tap();
    await expect(first.getByRole("status")).toHaveText("Saving…");
    await expect(zero).toHaveAttribute("aria-disabled", "true");
    expect(await page.evaluate(() => window.scrollY)).toBe(originalScroll);
    await expect(page).toHaveURL(`${review.origin}/review`);
    await expect(second.getByRole("textbox", { name: "Reason" })).toHaveValue("This draft belongs to the next story.");

    await commitFirst;
    await third.getByRole("button", { name: "4 Great" }).tap();
    await expect(third.getByRole("status")).toHaveText("Saved 4 · Great");
    const thirdScroll = await page.evaluate(() => window.scrollY);
    await expect(page.getByText("1 of 50 reviewed")).toHaveCount(1);
    releaseFirst();
    await expect(first.getByRole("status")).toHaveText("Saved 0 · Bad");
    await expect(page.getByText("2 of 50 reviewed")).toHaveCount(1);
    await expect(second.getByRole("textbox", { name: "Reason" })).toHaveValue("This draft belongs to the next story.");
    expect(await page.evaluate(() => window.scrollY)).toBe(thirdScroll);
    await page.unroute("**/rate?from=review");

    const otherTab = await context.newPage();
    await otherTab.goto(`${review.origin}/review?story=${stories[0].id}`);
    await otherTab.getByRole("article").first().getByRole("button", { name: "3 Good" }).tap();
    await expect(otherTab.getByRole("article").first().getByRole("status")).toHaveText("Saved 3 · Good");
    const firstReason = first.getByRole("textbox", { name: "Reason" });
    await firstReason.fill(reason);
    const five = first.getByRole("button", { name: "5 Amazing" });
    await five.tap();
    await expect(first.getByRole("status")).toContainText("changed in another tab");
    await expect(first.getByRole("button", { name: "3 Good" })).toHaveAttribute("aria-pressed", "true");
    await expect(firstReason).toHaveValue(reason);
    await five.tap();
    await expect(first.getByRole("status")).toHaveText("Saved 5 · Amazing");
    await expect(five).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("2 of 50 reviewed")).toHaveCount(1);
    await otherTab.close();

    await page.route("**/rate?from=review", route => route.abort());
    await second.getByRole("button", { name: "0 Bad" }).tap();
    await expect(second.getByRole("status")).toContainText("could not be confirmed");
    await expect(second.getByRole("textbox", { name: "Reason" })).toHaveValue("This draft belongs to the next story.");
    await page.unroute("**/rate?from=review");

    await firstReason.focus();
    await page.keyboard.press("Tab");
    await expect(zero).toBeFocused();
    for (let i = 0; i < 5; i++) await page.keyboard.press("Tab");
    await expect(five).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(first.getByRole("status")).toHaveText("Saved 5 · Amazing");

    await page.getByRole("link", { name: "Taste profile" }).tap();
    await expect(page.getByRole("heading", { name: "Recurring preferences" })).toBeVisible();
    const craft = page.locator("details").filter({ has: page.locator("summary").getByText(/^craft/u) });
    await craft.locator("summary").tap();
    await expect(craft.getByText(reason, { exact: true })).toBeVisible();
    await expect(page.locator(".notes").getByText(reason, { exact: false })).toBeVisible();
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    await expect(page.getByText("Fewer than three related ratings are available.", { exact: false })).toBeVisible();
    const exportResponse = await page.request.get(`${review.origin}/profile.json`);
    expect(await exportResponse.json()).toMatchObject({ labelCount: 2, revisionCount: 5, histogram: [0, 0, 0, 0, 1, 1] });
    expect(pageErrors).toEqual([]);

    const plainContext = await browser.newContext({ ...devices["Pixel 7"], javaScriptEnabled: false });
    const plain = await plainContext.newPage();
    await plain.goto(`${review.origin}/review`);
    const plainCard = plain.getByRole("article").nth(1);
    await plainCard.getByRole("textbox", { name: "Reason" }).fill("Saved without JavaScript.");
    await plainCard.getByRole("button", { name: "2 Weak" }).tap();
    await expect(plain).toHaveURL(/\/review\?saved=6#rating-/u);
    await expect(plain.getByRole("article")).toHaveCount(50);
    await expect(plainCard.getByRole("status")).toBeInViewport();
    await expect(plainCard.getByRole("status")).toHaveText("Saved 2 · Weak");
    await expect(plainCard.getByRole("textbox", { name: "Reason" })).toHaveValue("Saved without JavaScript.");
    await plainContext.close();

    await review.close();
    review = undefined;
    await writeFile(corpusPath, JSON.stringify(stories.slice(1)));
    review = await startReview({ dbPath, corpusPath, port: 0 });
    await page.goto(`${review.origin}/rated`);
    await page.getByRole("link", { name: stories[0].title, exact: false }).tap();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(stories[0].title);
    await expect(page.getByRole("textbox", { name: "Reason" })).toHaveValue(reason);
    await expect(page.getByText("Current rating")).toContainText("5 · Amazing");
    await page.getByRole("button", { name: "3 Good" }).tap();
    await expect(page.getByRole("status")).toHaveText("Saved 3 · Good");
    await expect(page).toHaveURL(/\/rated\?revision=7/u);
    await expect(page.getByRole("link", { name: "Previous rating" })).toHaveAttribute("href", "/rated?revision=5#rating");
    await page.reload();
    await expect(page.getByText("Current rating")).toContainText("3 · Good");
    await page.getByRole("link", { name: "Previous rating" }).tap();
    await expect(page.getByText("Recorded rating")).toContainText("5 · Amazing");
    await expect(page.getByRole("button", { name: "0 Bad" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Current rating" })).toHaveCount(1);

    await page.route("https://grist.org/**", route => route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><main id="content">Publisher story</main><script>document.querySelector("main").textContent="Script executed"</script>',
    }));
    await writeFile(corpusPath, JSON.stringify([{
      ...stories[1], url: gristUrl, body: [], bodyLinks: undefined,
      hostedArticle: { url: `${gristUrl}#content`, textSha256: "a".repeat(64) },
    }]));
    await page.goto(`${review.origin}/review`);
    const frame = page.locator("iframe");
    for (const width of [360, 375, 390, 412, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await frame.scrollIntoViewIfNeeded();
      const bounds = await frame.boundingBox();
      expect(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.height > 300).toBe(true);
    }
    await expect(frame.contentFrame().locator("main")).toHaveText("Publisher story");
    await first.getByRole("button", { name: "4 Great" }).tap();
    await expect(first.getByRole("status")).toHaveText("Saved 4 · Great");
    await page.goto(`${review.origin}/rated`);
    await page.getByText(stories[1].title, { exact: true }).first().tap();
    await expect(page.locator("iframe").contentFrame().locator("main")).toHaveText("Publisher story");
    await writeFile(corpusPath, JSON.stringify(stories.slice(1)));

    const verificationCorpus = process.env.DOBROVINKY_EDITORIAL_TEST_CORPUS;
    if (verificationCorpus) {
      const expected = await loadStories(verificationCorpus);
      expect(expected).toHaveLength(50);
      await writeFile(corpusPath, JSON.stringify(expected));
      await page.goto(`${review.origin}/review`);
      await expect(cards).toHaveCount(50);
      for (const [index, story] of expected.entries()) {
        const card = cards.nth(index);
        await expect(card.getByRole("heading", { level: 2 })).toHaveText(story.title);
        expect(await card.locator(".article-intro").allTextContents()).toEqual(story.intro ? [story.intro] : []);
        expect(await card.locator(".article-body > p:not(.article-credit)").allTextContents()).toEqual(story.body);
        const frames = card.locator("iframe");
        if (story.hostedArticle) {
          await expect(frames).toHaveAttribute("src", story.hostedArticle.url);
        } else {
          await expect(frames).toHaveCount(0);
        }
        expect(await card.locator(".tags li").allTextContents()).toEqual(story.tags.map(tag => tag.replaceAll("_", " ")));
      }
      console.log("Verified headlines, intros, body paragraphs and tags for all 50 corpus stories in the browser.");
    }

    if (process.env.DOBROVINKY_EDITORIAL_SCREENSHOT) {
      await page.goto(`${review.origin}/review`);
      await cards.first().getByRole("link", { name: "Rate story" }).tap();
      await page.screenshot({ path: process.env.DOBROVINKY_EDITORIAL_SCREENSHOT });
    }
    console.log("Passed Chromium touch checks at 360, 375, 390, 412 and 430px, interrupted and concurrent saves, keyboard, plain form, profile, and restart.");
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
