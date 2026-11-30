import { randomUUID } from "node:crypto";
import { closeSync, openSync, readFileSync, renameSync } from "node:fs";
import { link, mkdir, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseStory, type Story } from "../../worker/editorial-review/story";
import { importTargets, type ImportTarget } from "./import-article";

export const defaultImportPath = ".local/editorial/imports";

function matchesBrief(story: Pick<Story, "id" | "url" | "publisher">, target: ImportTarget) {
  const { id, url, publisher } = target.brief;
  return story.id === id && story.url === url && story.publisher === publisher;
}

export function readImportedStory(directory: string, target: ImportTarget) {
  let bytes: string;
  try {
    bytes = readFileSync(join(directory, target.brief.id + ".json"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  const stored = JSON.parse(bytes);
  const story = parseStory(stored?.story);
  if (stored?.schemaVersion !== 1 || !matchesBrief(story, target) || story.kind !== "article" ||
      stored.story.contentHash !== story.contentHash) {
    throw new Error("Invalid local article import for " + target.brief.publisher);
  }
  return story;
}

export function applyImportedStories<T extends Pick<Story, "id" | "url" | "publisher">>(
  stories: T[], directory: string,
): (T | Story)[] {
  const targets = Object.values(importTargets);
  return stories.map(story => {
    const target = targets.find(candidate => matchesBrief(story, candidate));
    return target ? readImportedStory(directory, target) ?? story : story;
  });
}

function replaceImportedStory(
  directory: string, temporary: string, filename: string, target: ImportTarget, story: Story, expectedHash: string,
) {
  // SQLite releases the writer lock even if a process exits between comparison and rename.
  const lockPath = join(directory, ".replace-lock.sqlite");
  closeSync(openSync(lockPath, "a", 0o600));
  const lock = new DatabaseSync(lockPath, { timeout: 2000 });
  try {
    lock.exec("BEGIN IMMEDIATE");
    const current = readImportedStory(directory, target);
    if (current?.contentHash === story.contentHash) return "unchanged";
    if (!current || current.contentHash !== expectedHash) {
      throw new Error("The current import differs from the preview. Preview the article again before replacing.");
    }
    renameSync(temporary, filename);
    return "saved";
  } finally {
    lock.close();
  }
}

export async function saveImportedStory(directory: string, target: ImportTarget, story: Story, expectedHash?: string) {
  if (!matchesBrief(story, target) || story.kind !== "article" || parseStory(story).contentHash !== story.contentHash) {
    throw new Error("The supplied article does not match the import record.");
  }
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const filename = join(directory, target.brief.id + ".json");
  const temporary = join(directory, "." + randomUUID() + ".tmp");
  const file = await open(temporary, "wx", 0o600);
  let renamed = false;
  try {
    try {
      await file.writeFile(JSON.stringify({ schemaVersion: 1, story }, null, 2) + "\n");
      await file.sync();
    } finally {
      await file.close();
    }
    if (expectedHash) {
      const result = replaceImportedStory(directory, temporary, filename, target, story, expectedHash);
      renamed = result === "saved";
      return result;
    }
    try {
      // Publish a finished file without clobbering another submission for the same story.
      await link(temporary, filename);
      return "saved";
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (readImportedStory(directory, target)?.contentHash === story.contentHash) return "unchanged";
      throw new Error("A different version of this story was already imported. Use --preview to review a replacement.");
    }
  } finally {
    if (!renamed) await unlink(temporary);
  }
}
