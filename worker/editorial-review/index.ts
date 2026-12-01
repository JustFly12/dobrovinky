import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defaultImportPath } from "../../scripts/editorial/import-store";
import { buildProfile, scoreStory } from "./profile";
import { openRatings } from "./ratings";
import { startReview } from "./server";
import { parseStory } from "./story";

async function run([command = "serve", filename, ...extra]: string[]) {
  if (extra.length || !["serve", "profile", "score"].includes(command) || (command === "score") !== Boolean(filename)) {
    throw new Error("Usage: npm run editorial:review -- [serve | profile | score <story.json>]");
  }
  const dbPath = resolve(process.env.DOBROVINKY_EDITORIAL_DB ?? ".local/editorial/ratings.sqlite");
  if (command === "serve") {
    const defaultCorpus = resolve(".local/editorial/stories.json");
    const corpusPath = resolve(process.env.DOBROVINKY_EDITORIAL_CORPUS ?? defaultCorpus);
    const imports = corpusPath === defaultCorpus ? resolve(defaultImportPath) : undefined;
    const editionPaths = corpusPath === defaultCorpus ? [
      resolve(".local/direct-news-launch/one-story-review-v2.json"),
      resolve(".local/direct-news-launch/ready-czech-edition.json"),
    ] : [];
    const port = Number(process.env.DOBROVINKY_EDITORIAL_PORT ?? 3219);
    if (port === 0) throw new Error("Choose a review port between 1024 and 65535.");
    const server = await startReview({ dbPath, corpusPath, imports, editionPaths, port });
    console.log(`Editorial review listening at ${server.origin}/review`);
    return;
  }
  const ratings = openRatings(dbPath);
  try {
    const profile = buildProfile(ratings.revisions());
    const output = command === "score"
      ? scoreStory(profile, parseStory(JSON.parse(await readFile(filename, "utf8"))))
      : profile;
    console.log(JSON.stringify(output, null, 2));
  } finally {
    ratings.close();
  }
}

run(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Editorial review failed.");
  process.exitCode = 1;
});
