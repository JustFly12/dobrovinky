import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { readAttemptJournal } from "../../lib/db/attempt-journal";
import { createMigrator } from "../../lib/db/migrator";
import { createWriter } from "../../lib/db/writer";
import { pilots } from "../../lib/ingestion/sources";
import { reviewOne } from "../../scripts/editorial/review-one";
import { writeCzechEdition } from "../../worker/editorial/edition";
import { createEditorialModel, hash } from "../../worker/editorial/model";
import { buildProfile } from "../../worker/editorial-review/profile";
import { openRatings } from "../../worker/editorial-review/ratings";
import { parseStory } from "../../worker/editorial-review/story";

const at = Date.UTC(2026, 11, 1, 21);
const pilot = pilots.find(pilot => pilot.source.id === "reasons-to-be-cheerful")!;
const url = "https://reasonstobecheerful.world/community-garden/";
const paragraphs = [
  "Neighbors stocked a garden shed with tools and posted instructions beside the entrance. Volunteers meet there every weekend to share seeds and discuss which crops suit the soil.",
  "The organizers recorded each planting in a common notebook at the library. Readers can use the notes to plan the next growing season and avoid repeating earlier mistakes.",
];
const translated: Record<string, string> = {
  headline: "Sousedé rozšířili zahradu",
  perex: "Návštěvníci mohou využít společné nářadí.",
  p0: "Sousedé vybavili zahradní domek nářadím a vyvěsili pokyny u vchodu. Dobrovolníci se tam scházejí každý víkend, vyměňují si semena a probírají, kterým plodinám se v této půdě daří.",
  p1: "Pořadatelé zapsali každou výsadbu do společného sešitu v knihovně. Čtenáři mohou podle poznámek naplánovat příští pěstitelskou sezónu a vyhnout se dřívějším chybám.",
};
const body = `<html lang="en"><head><link rel="canonical" href="${url}"></head><body>
<h1>Neighbors expand a garden</h1><p class="subcaption">Visitors can use the shared tools.</p>
<div class="article-text">${paragraphs.map(p => "<p>" + p + "</p>").join("")}<figure><img src="https://reasonstobecheerful.world/community-garden.jpg"><figcaption>Hope Evans carries a shovel. Credit: Sam Lake</figcaption></figure></div></body></html>`;
const capture = Buffer.from(body);
const repairedParagraph = "Čtenáři najdou v knihovně společný sešit, do něhož pořadatelé zapisují každou výsadbu. Podle poznámek mohou naplánovat příští pěstitelskou sezónu a vyhnout se dřívějším chybám.";
const repairStages = ["summary", "full", "edition", "editioncheck", "editionrevise", "editioncheck", "editionrepair", "editioncheck"];

it("requires zero captions in both drafts when the source has none", async () => {
  const stages: string[] = [];
  const result = await writeCzechEdition({
    id: "captionless-edition", extractionId: "captionless-original", extractionDigest: hash(body), fullReviewId: "full",
    original: { language: "en", headline: "Neighbors expand a garden", perex: "Visitors can use the shared tools.", paragraphs, captions: [] },
  }, {
    async request(purpose, prompt) {
      const { snapshot, feedback } = JSON.parse(prompt.input);
      stages.push(prompt.schemaName);
      if (purpose === "fidelity") {
        return { output: { snapshot, decision: "pass", issues: [] }, model: "fixture", usageId: "verified" };
      }
      const schema = prompt.schema as { properties: Record<string, unknown> };
      expect(schema.properties.captions).toMatchObject({ minItems: 0, maxItems: 0 });
      if (stages.length === 2) expect(feedback).toEqual({ category: "invalid-captions" });
      return { model: "fixture", usageId: "draft-" + stages.length, output: {
        snapshot, headline: translated.headline, perex: translated.perex, paragraphs: [translated.p0, translated.p1],
        captions: stages.length === 1 ? ["Vymyšlený popisek."] : [], scope: "full",
      } };
    },
  });
  expect(result.captions).toEqual([]);
  expect(stages).toEqual(["article_edition_v2", "article_editionrevise_v2", "article_editioncheck_v2"]);
});

it.each([false, true])("uses drafting guidance compatible with existing model usage (%s)", async prior => {
  const legacyInputs = [
    "b3ab8d2e2bf44cc9d34133410017e9a7910243a7d0878495c985c98ba2222c6d",
    "784120c99378e39a57e87968a554c39b9493bef0b27389dbe10ffe7e282e220b",
    "52c4ee28dc2efa3f98ffdd8845a5bde7ba073cf03cc956e3a6e0dd7d42e3fff7",
  ];
  const lookedUp: string[] = [];
  const requests: { input: string; instructions: string }[] = [];
  await writeCzechEdition({
    id: "decade-edition", extractionId: "decade-original", extractionDigest: hash("decade source"), fullReviewId: "full-review",
    original: { language: "en", headline: "A library celebrates a neighborhood project", perex: "It shares an account of how the neighborhood has changed.",
      paragraphs: ["The first homes were built in the 1950s. The library volunteers later recorded their history and shared it with readers."],
      captions: [] },
  }, {
    async hasPriorRequest(purpose: string, input: string) {
      if (purpose === "translation") lookedUp.push(hash(input));
      return purpose === "translation" && prior;
    },
    async request(purpose, prompt) {
      const { snapshot, feedback } = JSON.parse(prompt.input);
      requests.push({ input: hash(prompt.input), instructions: prompt.instructions });
      if (purpose === "fidelity") {
        return { output: { snapshot, decision: "pass", issues: [] }, model: "fixture", usageId: "verified" };
      }
      const first = prompt.schemaName === "article_edition_v2";
      if (!first) expect(feedback).toEqual({ category: "unsupported-figure" });
      return { model: "fixture", usageId: "draft", output: { snapshot,
        headline: "Knihovna připomíná proměnu čtvrti", perex: "Dobrovolníci dali dohromady příběh místa, kde lidé žijí.",
        paragraphs: [first ? "První domy vznikly v 50. letech." : "První domy vznikly v padesátých letech dvacátého století."],
        captions: [], scope: "full",
      } };
    },
  });
  expect(lookedUp).toEqual([legacyInputs[0]]);
  if (prior) {
    expect(requests.map(request => request.input)).toEqual(legacyInputs);
    expect(requests.map(request => hash(request.instructions))).toEqual([
      "963c829fef9d62e0a8072381d7ddb2b2ea00094ac1a54eab25e6e9863a45a6ea",
      "1c09b7b328f6a45e165efc667df58c3c6c65a7babc6c71b8f0b91066857f0793",
      "feceecd772e5d5e3ce4dcd841fd0e7808ca30291daffb9e24fa8356409b94314",
    ]);
  } else {
    expect(requests).toHaveLength(3);
    expect(requests[0].input).not.toBe(legacyInputs[0]);
    for (const { instructions } of requests.slice(0, 2)) {
      expect(instructions).toContain("spell it out in Czech words");
      expect(instructions).toContain("v padesátých letech dvacátého století");
    }
    expect(hash(requests[2].instructions)).toBe("feceecd772e5d5e3ce4dcd841fd0e7808ca30291daffb9e24fa8356409b94314");
  }
});

it.each([false, true])("binds a new fidelity snapshot and preserves the schema for a prior request (%s)", async prior => {
  const lookedUp: Array<[string, number]> = [];
  const drafts = ["Nový text příběhu se začíná jinde než perex."];
  await writeCzechEdition({
    id: "snapshot-edition", extractionId: "snapshot-original", extractionDigest: hash("snapshot source"), fullReviewId: "full-review",
    original: { language: "en", headline: "A library project", perex: "New work brings more books to readers.",
      paragraphs: ["Volunteers prepared a room and added shelves for the new library."], captions: [] },
  }, {
    async hasPriorRequest(purpose: string, input: string, attempt: number) {
      if (purpose !== "fidelity") return false;
      lookedUp.push([input, attempt]);
      return prior;
    },
    async request(purpose, prompt) {
      const { snapshot } = JSON.parse(prompt.input);
      if (purpose === "fidelity") {
        expect(lookedUp).toHaveLength(1);
        expect(lookedUp[0][1]).toBe(0);
        expect(lookedUp[0][0] === prompt.input).toBe(prior);
        const schema = prompt.schema as { properties: Record<string, unknown> };
        expect(schema.properties.snapshot).toEqual(prior ? { type: "string" } : { type: "string", enum: [snapshot] });
        return { output: { snapshot, decision: "pass", issues: [] }, model: "fixture", usageId: "verified" };
      }
      return { output: { snapshot, headline: "Knihovna připomíná proměnu čtvrti", perex: "Dobrovolníci pomohli novým čtenářům.",
        paragraphs: drafts, captions: [], scope: "full" }, model: "fixture", usageId: "draft" };
    },
  });
});

it.each([
  { scenario: "summary rejection", summary: "reject", full: "publish", status: "reject", purposes: ["summary"] },
  { scenario: "thin summary", summary: "uncertain", full: "publish", status: "pass", purposes: ["summary", "full", "edition", "editioncheck"] },
  { scenario: "full-text rejection", summary: "publish", full: "reject", status: "reject", purposes: ["summary", "full"] },
  { scenario: "provider failure", summary: "unavailable", full: "publish", status: "hold", purposes: ["summary"] },
  { scenario: "fidelity hold", summary: "publish", full: "publish", status: "hold", purposes: repairStages },
  { scenario: "fidelity repair", summary: "publish", full: "publish", status: "pass", purposes: repairStages },
  { scenario: "duplicate passage repair", summary: "publish", full: "publish", status: "hold", purposes: repairStages.slice(0, -1) },
  { scenario: "unbound passage repair", summary: "publish", full: "publish", status: "hold", purposes: repairStages.slice(0, -1) },
  { scenario: "unsupported figure in passage repair", summary: "publish", full: "publish", status: "hold", purposes: repairStages.slice(0, -1) },
  { scenario: "unnecessary shortening", summary: "publish", full: "publish", status: "hold", purposes: ["summary", "full", "edition", "editionrevise"] },
  { scenario: "blank separators", summary: "publish", full: "publish", status: "pass", purposes: ["summary", "full", "edition", "editioncheck"] },
  { scenario: "empty body", summary: "publish", full: "publish", status: "pass", purposes: ["summary", "full", "edition", "editionrevise", "editioncheck"] },
  { scenario: "blank caption", summary: "publish", full: "publish", status: "pass", purposes: ["summary", "full", "edition", "editionrevise", "editioncheck"] },
  { scenario: "missing photo credit", summary: "publish", full: "publish", status: "pass", purposes: ["summary", "full", "edition", "editionrevise", "editioncheck"] },
  { scenario: "fidelity revision", summary: "publish", full: "publish", status: "pass", purposes: ["summary", "full", "edition", "editioncheck", "editionrevise", "editioncheck"] },
  { scenario: "fidelity unavailable", summary: "publish", full: "publish", status: "hold", purposes: ["summary", "full", "edition", "editioncheck"] },
  { scenario: "full pass", summary: "publish", full: "publish", status: "pass", purposes: ["summary", "full", "edition", "editioncheck"] },
])("keeps a $scenario private and dispatches only the legitimate stages", async ({ scenario, summary, full, status, purposes }) => {
  const root = mkdtempSync(join(tmpdir(), "dobrovinky-one-story-"));
  const target = { kind: "local" as const, filename: join(root, "queue.sqlite") };
  const migrator = createMigrator(target);
  try { await migrator.migrate(); } finally { migrator.close(); }
  let now = at;
  const writer = createWriter(target, { clock: () => now });
  try {
    await writer.putPublisher({ ...pilot.publisher, enabled: true });
    await writer.putSource({ ...pilot.source, enabled: true });
    const fence = (await writer.claim({ job: "fixture", owner: "fixture", dueAt: at, ttlMs: 180_000 }))!;
    const observed = await writer.upsertItem(fence, pilot.source.id, {
      id: "one-story-fixture", publisherId: pilot.publisher.id, headline: "Garden news",
      description: "A neighborhood story about shared tools.", canonicalUrl: url, language: "en", observedAt: at,
      contentDigest: hash("fixture-feed"), cluster: { id: "fixture-cluster", fingerprint: hash("cluster"), headlineTokens: "garden news" },
    });
    const item = await writer.commitStage(fence, { itemId: observed.id, expectedStage: observed.stage, expectedRevision: observed.revision,
      inputDigest: observed.inputDigest, result: { kind: "prefilter", decision: "pass" } });
    await writer.finishClaim(fence, "success", 1);

    const artifactPath = join(root, "result.json");
    const journalPath = join(root, "journal.ndjson");
    const ratings = openRatings(join(root, "ratings.sqlite"));
    let profile;
    try {
      for (const id of ["one", "two"]) {
        ratings.save({ story: parseStory({ id, title: "Other story", body: ["Private text"], url: "https://example.org/" + id,
          publisher: "Fixture publisher", language: "en", tags: ["gardens"] }), score: 5, reason: "Private reason", previous: null });
      }
      profile = buildProfile(ratings.revisions());
    } finally { ratings.close(); }
    const sent: string[] = [];
    const repair = purposes.includes("editionrepair");
    let revisionCheckSnapshot: string | undefined;
    const primary = { model: "fixture", priceVersion: "fixture", expiresAt: at + 180_000, contextTokens: 100_000,
      maxOutputTokens: 4096, inputMicroUsdPerMillion: 750_000, outputMicroUsdPerMillion: 4_500_000 };
    const model = createEditorialModel({ writer, apiKey: "fixture", projectId: "proj_fixture", journalPath, primary,
      stronger: scenario === "fidelity revision" || repair ? { ...primary, model: "fixture-stronger" } : undefined,
      now: () => at,
      transport: async (_, init) => {
        const payload = JSON.parse(String(init?.body));
        const input = JSON.parse(payload.input[0].content[0].text);
        const purpose = payload.text.format.name.split("_")[1];
        sent.push(purpose);
        const snapshot = input.snapshot;
        let output: Record<string, unknown> = { snapshot };
        if (purpose === "summary" || purpose === "full") {
          expect(input.sourceUrl).toBe(url);
          expect(input.publisherEditorialPolicy).toMatchObject({
            sourceUrl: "https://reasonstobecheerful.world/editorial-and-ethics-policy/",
            publisherStatement: expect.stringMatching(/no role in assigning, reviewing or editing/),
          });
          expect(input.subjectId).toBe(item.id);
          expect(input.paragraphs).toEqual(purpose === "full" ? paragraphs : undefined);
          expect(input.ownerEvidence.map((signal: string) => JSON.parse(signal))).toEqual([
            { tag: "gardens", ratings: "high", matching: 2, total: 2 },
          ]);
          if (purpose === "summary" && summary === "unavailable") return new Response(null, { status: 503 });
          output = { snapshot, stress: 0, core_subject_traumatic: false, flags: purpose === "summary" && summary === "uncertain" ? ["needs_context"] : [], topic_tags: ["gardens"],
            interest: 3, credibility: 3, novelty: 3, category: "priroda", image_ok: null,
            decision: purpose === "summary" ? summary : full, confidence: 0.9, reason: "Fixture assessment." };
        }
        if (purpose === "edition" || purpose === "editionrevise") {
          expect(payload.text.format.schema.properties.scope.enum).toEqual(["full"]);
          expect(payload.text.format.schema.properties.captions).toMatchObject({ minItems: 1, maxItems: 1 });
          output = { snapshot, headline: translated.headline, perex: translated.perex,
            paragraphs: [translated.p0, translated.p1], captions: ["Foto: Sam Lake"],
            scope: scenario === "unnecessary shortening" ? "shortened" : "full" };
          if (purpose === "edition") {
            if (scenario === "blank separators") output.paragraphs = [translated.p0, "", translated.p1, " \t "];
            if (scenario === "empty body") output.paragraphs = ["", " "];
            if (scenario === "blank caption") output.captions = [" "];
            if (scenario === "missing photo credit") output.captions = ["Hope Evans nese lopatu."];
          } else {
            expect(input.original.paragraphs).toEqual(paragraphs);
            expect(input.previousDraft.snapshot).not.toBe(snapshot);
            if (scenario === "fidelity revision" || repair) {
              expect(input.feedback).toEqual({ issues: ["A material source fact changed."] });
            } else {
              expect(input.feedback.category).toBe(scenario === "empty body" ? "invalid-body"
                : (scenario === "blank caption" || scenario === "missing photo credit") ? "invalid-captions" : "invalid-scope");
            }
          }
        }
        if (purpose === "editionrepair") {
          expect(payload.model).toBe("fixture");
          expect(payload.text.format.schema.properties.snapshot.enum).toEqual([snapshot]);
          expect(input.original.paragraphs).toEqual(paragraphs);
          expect(input.previousDraft).toMatchObject({ paragraphs: [translated.p0, translated.p1], captions: ["Foto: Sam Lake"] });
          expect(input.feedback).toEqual({ issues: ["The second paragraph changes where the notebook is kept."] });
          const edit = { section: "paragraph", index: 1,
            text: scenario === "unsupported figure in passage repair" ? repairedParagraph + " Sešit má 527 stran." : repairedParagraph };
          output = { snapshot: scenario === "unbound passage repair" ? revisionCheckSnapshot : snapshot,
            edits: scenario === "duplicate passage repair" ? [edit, { ...edit, text: translated.p1 }] : [edit] };
        }
        if (purpose === "editioncheck") {
          if (scenario === "fidelity unavailable") return new Response(null, { status: 503 });
          const afterRevision = sent.includes("editionrevise");
          const afterRepair = sent.includes("editionrepair");
          if ((scenario === "fidelity revision" || repair) && afterRevision) expect(payload.model).toBe("fixture-stronger");
          if (repair && afterRevision && !afterRepair) revisionCheckSnapshot = snapshot;
          if (afterRepair) {
            expect(snapshot).not.toBe(revisionCheckSnapshot);
            expect(input.original.paragraphs).toEqual(paragraphs);
            expect(input.edition).toEqual({ language: "cs", headline: translated.headline, perex: translated.perex,
              paragraphs: [translated.p0, repairedParagraph], captions: ["Foto: Sam Lake"], scope: "full" });
            expect(input.feedback).toBeUndefined();
          }
          const issues = repair && afterRevision && !afterRepair ? ["The second paragraph changes where the notebook is kept."]
            : repair && !afterRevision || scenario === "fidelity revision" && !afterRevision || scenario === "fidelity hold"
              ? ["A material source fact changed."] : [];
          output = { snapshot, decision: issues.length ? "hold" : "pass", issues };
        }
        return Response.json({ id: "fixture-" + purpose, model: payload.model, status: "completed",
          output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }],
          usage: { input_tokens: 100, output_tokens: 50 } });
      },
    });
    const binding = { id: item.id, sourceId: pilot.source.id, url, inputDigest: item.inputDigest, captureSha256: hash(body) };
    const args = { writer, model, binding, capture, artifactPath, profile, now: () => now };
    await expect(reviewOne({ ...args, capture: Buffer.from(body + "tampered") })).rejects.toThrow("capture");
    const canonical = `<link rel="canonical" href="${url}">`;
    const invalidCaptures = ["", '<link rel="canonical">', '<link rel="canonical" href="#fragment">',
      canonical.replace("community-garden", "another-article"), canonical + canonical,
      canonical + canonical.replace("community-garden", "another-article")].map(invalid => body.replace(canonical, invalid));
    invalidCaptures.push(body.replace(canonical, "").replace("<body>", "<body>" + canonical));
    for (const wrong of invalidCaptures) {
      await expect(reviewOne({ ...args, capture: Buffer.from(wrong), binding: { ...binding, captureSha256: hash(wrong) } }))
        .rejects.toThrow("publisher canonical");
    }
    expect(sent).toEqual([]);
    const result = await reviewOne(args);
    expect(result).toMatchObject({ schemaVersion: 2, status, sourceUrl: url, itemId: item.id });
    const oldSubject = "private-one-story-v2/" + binding.id + "/" + binding.inputDigest + "/" + binding.captureSha256;
    for (const { purpose, attempt, usageId } of result.receipts) {
      if (purpose === "summary" || purpose === "full") {
        expect(usageId).not.toBe("editorial-" + hash(JSON.stringify([oldSubject, purpose, attempt])));
      }
    }
    if (summary === "unavailable") expect(result.reason).toBe("summary-unavailable");
    expect(result.original.paragraphs).toEqual(paragraphs);
    expect(result.czech?.paragraphs).toEqual(status === "pass"
      ? [translated.p0, scenario === "fidelity repair" ? repairedParagraph : translated.p1] : undefined);
    expect(JSON.parse(readFileSync(artifactPath, "utf8"))).toEqual(result);
    expect(statSync(artifactPath).mode & 0o777).toBe(0o600);
    await expect(reviewOne(args)).rejects.toThrow("exists");
    if (scenario === "fidelity revision" || scenario === "fidelity repair") {
      now += 1_000;
      const replay = await reviewOne({ ...args, artifactPath: join(root, "replay.json") });
      expect(replay.czech).toEqual(result.czech);
      expect(replay.receipts).toEqual(result.receipts);
      expect(new Set(result.receipts.map(receipt => receipt.usageId)).size).toBe(purposes.length);
      expect(result.receipts.at(-1)?.attempt).toBe(1);
      expect(result.czech?.fidelityUsageId).toBe(result.receipts.at(-1)?.usageId);
      expect(result.czech?.escalationUsageId).toBe(result.czech?.fidelityUsageId);
    }
    expect(sent).toEqual(purposes);
    expect(readAttemptJournal(journalPath)).toHaveLength(purposes.length);
    expect(await writer.getItemState(item.id)).toEqual(item);
    const db = new DatabaseSync(target.filename, { readOnly: true });
    try {
      expect(db.prepare("SELECT COUNT(*) AS count FROM review").get()?.count).toBe(0);
      expect(db.prepare("SELECT COUNT(*) AS count FROM article").get()?.count).toBe(0);
      expect(db.prepare("SELECT status FROM llm_usage").all().map(row => row.status))
        .toEqual(purposes.map((purpose, i) => (summary === "unavailable" || scenario === "fidelity unavailable") && i === purposes.length - 1 ? "unknown" : "confirmed"));
    } finally { db.close(); }
  } finally { writer.close(); rmSync(root, { force: true, recursive: true }); }
});

it.each(["CC BY 4.0", "CC BY-SA 3.0", "CC BY-NC 4.0", "CC BY-ND 4.0", "CC BY-NC-SA 4.0", "CC BY-NC-ND 4.0"])("accepts an unchanged %s photo license in a Czech caption", async license => {
  const stages: string[] = [];
  const result = await writeCzechEdition({
    id: "cc-license-edition", extractionId: "cc-license-original", extractionDigest: hash("license source"), fullReviewId: "full",
    original: { language: "en", headline: "Neighbors expand a garden", perex: "Visitors can use the shared tools.", paragraphs,
      captions: [`A bird on the water (${license}).`] },
  }, {
    async request(purpose, prompt) {
      const { snapshot } = JSON.parse(prompt.input);
      stages.push(prompt.schemaName);
      if (purpose === "fidelity") return { output: { snapshot, decision: "pass", issues: [] }, model: "fixture", usageId: "verified" };
      return { model: "fixture", usageId: "draft", output: { snapshot, headline: translated.headline, perex: translated.perex,
        paragraphs: [translated.p0, translated.p1], captions: [`Pták na vodě (${license}).`], scope: "full" } };
    },
  });
  expect(result.captions).toEqual([`Pták na vodě (${license}).`]);
  expect(stages).toEqual(["article_edition_v2", "article_editioncheck_v2"]);
});

it.each([
  ["changed version", "Pták na vodě (CC BY 3.0)."],
  ["changed license", "Pták na vodě (CC BY-SA 4.0)."],
  ["invented numerical fact", "Na vodě jsou 4 ptáci (CC BY 4.0)."],
])("rejects %s even when the source has a CC BY 4.0 caption", async (_label, caption) => {
  const stages: string[] = [];
  const result = await writeCzechEdition({
    id: "cc-invalid-edition", extractionId: "cc-invalid-original", extractionDigest: hash("license source"), fullReviewId: "full",
    original: { language: "en", headline: "Neighbors expand a garden", perex: "Visitors can use the shared tools.", paragraphs,
      captions: ["A bird on the water (CC BY 4.0)."] },
  }, {
    async request(purpose, prompt) {
      const { snapshot, feedback } = JSON.parse(prompt.input);
      stages.push(prompt.schemaName);
      if (purpose === "fidelity") return { output: { snapshot, decision: "pass", issues: [] }, model: "fixture", usageId: "verified" };
      if (prompt.schemaName === "article_editionrevise_v2") expect(feedback).toEqual({ category: "unsupported-figure" });
      return { model: "fixture", usageId: "draft", output: { snapshot, headline: translated.headline, perex: translated.perex,
        paragraphs: [translated.p0, translated.p1], captions: [stages.length === 1 ? caption : "Pták na vodě (CC BY 4.0)."], scope: "full" } };
    },
  });
  expect(result.captions).toEqual(["Pták na vodě (CC BY 4.0)."]);
  expect(stages).toEqual(["article_edition_v2", "article_editionrevise_v2", "article_editioncheck_v2"]);
});

it.each([
  ["omitted", ["Pták na vodě.", "Pták na větvi (CC BY-SA 3.0)."]],
  ["swapped", ["Pták na vodě (CC BY-SA 3.0).", "Pták na větvi (CC BY 4.0)."]],
  ["new restriction with otherwise supported digits", ["Pták na vodě (CC BY-NC 4.0).", "Pták na větvi (CC BY-SA 3.0)."]],
])("rejects %s license tokens in ordered captions", async (_label, firstCaptions) => {
  const stages: string[] = [];
  const result = await writeCzechEdition({
    id: "cc-ordered", extractionId: "cc-ordered-original", extractionDigest: hash("ordered source"), fullReviewId: "full",
    original: { language: "en", headline: "Neighbors expand a garden", perex: "Visitors can use the shared tools.",
      paragraphs: [...paragraphs, "There were 4 birds and 0 nests."],
      captions: ["A bird on water (CC BY 4.0).", "A bird on a branch (CC BY-SA 3.0)."] },
  }, {
    async request(purpose, prompt) {
      const { snapshot, feedback } = JSON.parse(prompt.input);
      stages.push(prompt.schemaName);
      if (purpose === "fidelity") return { output: { snapshot, decision: "pass", issues: [] }, model: "fixture", usageId: "verified" };
      if (prompt.schemaName === "article_editionrevise_v2") expect(feedback).toEqual({ category: "unsupported-figure" });
      return { model: "fixture", usageId: "draft", output: { snapshot, headline: translated.headline, perex: translated.perex,
        paragraphs: [translated.p0, translated.p1], captions: stages.length === 1 ? firstCaptions :
          ["Pták na vodě (CC BY 4.0).", "Pták na větvi (CC BY-SA 3.0)."], scope: "full" } };
    },
  });
  expect(result.captions).toHaveLength(2);
  expect(stages).toEqual(["article_edition_v2", "article_editionrevise_v2", "article_editioncheck_v2"]);
});
