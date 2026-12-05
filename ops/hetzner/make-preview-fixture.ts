import assert from "node:assert/strict";
import { chmod, mkdir, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fixtureTime, makeMobileFixture } from "../../scripts/test/mobile-fixture";

const outputPath = process.argv[2];
if (!outputPath || process.argv.length !== 3) throw new Error("Usage: node --import tsx ops/hetzner/make-preview-fixture.ts NEW_DIRECTORY");
const destination = resolve(outputPath);
const databaseFile = join(destination, "news.sqlite");
const media = join(destination, "media");
const slug = "offline-500";

async function make() {
  await mkdir(destination, { mode: 0o700 });
  await makeMobileFixture(databaseFile, "bulk", media);
  const database = new DatabaseSync(databaseFile);
  try {
    database.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    const original = {
      language: "en", headline: "A small garden made for a Dobrovinky test",
      perex: "This fictional story and its locally generated image are used to verify the preview.",
      paragraphs: ["Two neighbors in the fictional village made a quiet courtyard garden.", "They chose herbs and flowers and left a small bench beside the path."],
      captions: ["A synthetic image for a fictional test story."],
    };
    const czech = {
      language: "cs", headline: "Malá zahrada pro test Dobrovinek",
      perex: "Smyšlený příběh a místně vytvořený obrázek slouží k ověření náhledu.",
      paragraphs: ["Dva sousedé vytvořili ve smyšlené vesnici klidnou zahradu ve dvoře.", "Vybrali bylinky a květiny a u cesty nechali malou lavičku."],
      captions: ["Syntetický obrázek pro smyšlený testovací příběh."],
    };
    assert.equal(database.prepare("UPDATE public_article SET headline=?,perex=?,czech=?,original=?,translation_notice=? WHERE slug=?")
      .run(czech.headline, czech.perex, JSON.stringify(czech), JSON.stringify(original), "Fiktivní ukázka české a anglické verze.", slug).changes, 1);
    // The shared layout fixture seeds jokes. Keep this hosted fixture entirely synthetic.
    database.exec(`DELETE FROM public_joke_bucket;
      DELETE FROM public_joke_sequence;
      DELETE FROM public_joke_pool;
      DELETE FROM public_joke_pool_state;
      COMMIT`);
    database.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    assert.equal(database.prepare("PRAGMA journal_mode=DELETE").get()?.journal_mode, "delete");
    assert.equal(database.prepare("PRAGMA quick_check").get()?.quick_check, "ok");
    assert.equal(database.prepare("PRAGMA foreign_key_check").all().length, 0);
    assert.equal(database.prepare("SELECT count(*) AS n FROM public_article").get()?.n, 500);
    assert.equal(database.prepare("SELECT count(*) AS n FROM public_article WHERE original IS NOT NULL").get()?.n, 1);
    assert.equal(database.prepare("SELECT count(*) AS n FROM public_joke_pool").get()?.n, 0);
    assert.equal(database.prepare("SELECT count(*) AS n FROM article").get()?.n, 0);
  } finally { database.close(); }
  for (const name of await readdir(media)) await chmod(join(media, name), 0o444);
  await chmod(media, 0o555);
  await chmod(databaseFile, 0o444);
  await chmod(destination, 0o755);
  console.log(JSON.stringify({ cases: 500, bilingual: 1, jokes: 0, journal: "delete", fixtureTime, sample: slug }));
}
void make().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
