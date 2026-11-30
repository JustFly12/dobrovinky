import { execFileSync } from "node:child_process";
import { constants, openSync, closeSync, fstatSync, readSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { extractOwnerArticle, importTargets } from "./import-article";
import { defaultImportPath, readImportedStory, saveImportedStory } from "./import-store";

const usage = `Usage: npm run editorial:import -- guardian|red-cross --clipboard|--file <path> [--preview | --replace <current-hash>]

Copy the complete article text or HTML, then run with --clipboard on macOS.
Use --file for a saved UTF-8 HTML or text file. Use --preview to check the
extraction and read the current hash before replacing an earlier import.
Open the local editorial review and refresh after saving.`;
const maxInput = 10 * 1024 * 1024;

function fileBytes(filename: string) {
  const descriptor = openSync(filename, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(descriptor);
    if (!stat.isFile() || stat.size > maxInput) throw new Error("Choose a regular file up to 10 MiB.");
    const buffer = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(descriptor, buffer, offset, buffer.length - offset, null);
      if (!count) break;
      offset += count;
    }
    if (offset > stat.size) throw new Error("The input file changed while reading. Try again.");
    return buffer.subarray(0, offset);
  } finally {
    closeSync(descriptor);
  }
}

function clipboardBytes() {
  if (process.platform !== "darwin") throw new Error("Clipboard import requires macOS. Use --file on this system.");
  try {
    return execFileSync("/usr/bin/pbpaste", [], {
      maxBuffer: maxInput, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, LANG: "en_US.UTF-8" },
    });
  } catch {
    throw new Error("Could not read the macOS clipboard. Copy article text or HTML, or use --file.");
  }
}

async function run() {
  const { values, positionals } = parseArgs({
    options: {
      clipboard: { type: "boolean" }, file: { type: "string" }, help: { type: "boolean", short: "h" },
      preview: { type: "boolean" }, replace: { type: "string" },
    },
    allowPositionals: true,
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const [name] = positionals;
  if (positionals.length !== 1 || (name !== "guardian" && name !== "red-cross") ||
      Boolean(values.clipboard) === (values.file !== undefined) || values.file === "" ||
      (values.replace !== undefined && (values.preview || !/^[0-9a-f]{64}$/u.test(values.replace)))) {
    throw new Error(usage);
  }
  const bytes = values.file ? fileBytes(values.file) : clipboardBytes();
  const target = importTargets[name];
  const story = extractOwnerArticle(new TextDecoder("utf-8", { fatal: true }).decode(bytes), target);
  const directory = resolve(defaultImportPath);
  if (values.preview) {
    const current = readImportedStory(directory, target);
    console.log("%s\n%s\n%d body blocks", stripVTControlCharacters(story.title), story.publisher, story.body.length);
    if (story.intro) console.log("Intro: %s", stripVTControlCharacters(story.intro));
    if (story.byline) console.log("Byline: %s", stripVTControlCharacters(story.byline));
    console.log("First: %s\nLast: %s", stripVTControlCharacters(story.body[0]), stripVTControlCharacters(story.body.at(-1)!));
    if (current) {
      const source = values.file ? "--file '" + values.file.replaceAll("'", "'\\''") + "'" : "--clipboard";
      console.log("Replace this import with:\n  npm run editorial:import -- %s %s --replace %s",
        name, source, current.contentHash);
    }
    return;
  }
  const result = await saveImportedStory(directory, target, story, values.replace);
  console.log("%s %s. Refresh the local review page.", result === "saved" ? "Imported" : "Already imported", story.publisher);
}

run().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Local article import failed.");
  process.exitCode = 1;
});
