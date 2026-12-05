import assert from "node:assert/strict";
import { chmod, mkdir, readdir, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { showcaseStories } from "./showcase-stories";
import { fixtureTime, makeMobileFixture } from "../../scripts/test/mobile-fixture";

const args = process.argv.slice(2);
const showcase = args.includes("--showcase");
const paths = args.filter(arg => arg !== "--showcase");
if (paths.length !== 1 || args.length !== (showcase ? 2 : 1)) throw new Error("Usage: node --import tsx ops/hetzner/make-preview-fixture.ts [--showcase] NEW_DIRECTORY");
const outputPath = paths[0];
const destination = resolve(outputPath);
const databaseFile = join(destination, "news.sqlite");
const media = join(destination, "media");
const slug = "offline-500";

async function make() {
  await mkdir(destination, { mode: 0o700 });
  await makeMobileFixture(databaseFile, "bulk", media);
  const database = new DatabaseSync(databaseFile);
  const keptMedia = new Set<string>();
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
    if (showcase) {
      const stories = [[slug, "zahrady", czech.headline, czech.perex, ...czech.paragraphs], ...showcaseStories] as const;
      const keep = new Set<string>(stories.map(story => story[0]));
      const articles = database.prepare("SELECT id, slug, release_seq, image FROM public_article").all() as { id: string; slug: string; release_seq: number; image: string }[];
      const removeMember = database.prepare("DELETE FROM public_category_member WHERE article_id=?");
      const removeArticle = database.prepare("DELETE FROM public_article WHERE id=?");
      const update = database.prepare("UPDATE public_article SET category_id=?,headline=?,perex=?,czech=?,publisher=? WHERE id=?");
      const addMember = database.prepare("INSERT INTO public_category_member VALUES (?,?,?)");
      for (const article of articles) {
        removeMember.run(article.id);
        if (!keep.has(article.slug)) { removeArticle.run(article.id); continue; }
        const story = stories.find(item => item[0] === article.slug)!;
        const [, category, headline, storyPerex, first, second] = story;
        const perex = article.slug === slug ? storyPerex : `Fiktivní příběh: ${storyPerex}`;
        const text = article.slug === slug ? czech : { language: "cs", headline, perex, paragraphs: [first, second], captions: ["Syntetický obrazec pro fiktivní příběh."] };
        const publisher = { name: "Fiktivní redakce – ukázka", url: `https://publisher.example.org/${article.slug}`, publishedAt: fixtureTime, byline: null };
        update.run(category, headline, perex, JSON.stringify(text), JSON.stringify(publisher), article.id);
        addMember.run(category, article.id, article.release_seq);
        if (category === "offline-animals" || category === "planeta") addMember.run("priroda", article.id, article.release_seq);
        const image = JSON.parse(article.image) as { digest: string };
        keptMedia.add(`${image.digest}.webp`);
      }
      assert.equal(keptMedia.size, stories.length);
    }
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
    assert.equal(database.prepare("SELECT count(*) AS n FROM public_article").get()?.n, showcase ? 14 : 500);
    assert.equal(database.prepare("SELECT count(*) AS n FROM public_article WHERE original IS NOT NULL").get()?.n, 1);
    assert.equal(database.prepare("SELECT count(*) AS n FROM public_joke_pool").get()?.n, 0);
    assert.equal(database.prepare("SELECT count(*) AS n FROM article").get()?.n, 0);
  } finally { database.close(); }
  for (const name of await readdir(media)) {
    if (showcase && !keptMedia.has(name)) await unlink(join(media, name));
    else await chmod(join(media, name), 0o444);
  }
  await chmod(media, 0o555);
  await chmod(databaseFile, 0o444);
  await chmod(destination, 0o755);
  console.log(JSON.stringify({ cases: showcase ? 14 : 500, showcase, bilingual: 1, jokes: 0, journal: "delete", fixtureTime, sample: slug }));
}
void make().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
