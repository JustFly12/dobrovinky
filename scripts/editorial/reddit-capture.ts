import { writeFile } from "node:fs/promises";
import type { Page } from "@playwright/test";

const listingUrl = "https://www.reddit.com/r/UpliftingNews/new/";

export async function saveRedditListing(page: Page, destination: string): Promise<string> {
  const response = await page.goto(listingUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
  if (!response?.ok()) {
    throw new Error(response ? `Reddit returned HTTP ${response.status()}.` : "Reddit returned no page.");
  }

  const cards = page.locator("shreddit-feed shreddit-post").first();
  const verification = page.getByRole("heading", { name: "Prove your humanity", exact: true });
  try {
    await cards.or(verification).first().waitFor({ state: "attached", timeout: 15_000 });
    if (await verification.isVisible()) {
      console.error("Reddit asks you to verify you’re human. Complete the check in Chrome within 2 minutes.");
      await cards.waitFor({ state: "attached", timeout: 120_000 });
    }
  } catch (error) {
    throw new Error("Reddit did not show any feed cards. No HTML was saved.", { cause: error });
  }

  const html = await page.content();
  await writeFile(destination, html, { encoding: "utf8", flag: "wx", mode: 0o600 });
  return html;
}
