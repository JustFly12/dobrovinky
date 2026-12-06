import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, linkSync, lstatSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { completeText, digest } from "../../lib/db/store";
import type { Fence, PreparedCzechEdition, TextVersion } from "../../lib/db/types";
import { createWriter, type PublicationWriter } from "../../lib/db/writer";
import { extractArticle } from "../../lib/ingestion/article";
import { elements, isElement, parseHtml } from "../../lib/ingestion/html";
import { normalizeArticleUrl, pilots, type ArticleRoute } from "../../lib/ingestion/sources";
import { buildProfile, type TasteProfile } from "../../worker/editorial-review/profile";
import { openRatings } from "../../worker/editorial-review/ratings";
import { createEditorialModel, EditorialBudgetPause, editorialRequestIdentity, hash, readModelRates, type EditorialModel, type ModelCall } from "../../worker/editorial/model";
import { assessScreening, matchesKeys, rubricVersion, screeningRequest, type ScreeningInput } from "../../worker/editorial/policy";
import { writeCzechEdition } from "../../worker/editorial/edition";

const localDirectory = ".local/direct-news-launch";
const database = localDirectory + "/news.sqlite";
const artifactPath = localDirectory + "/one-story-review-v2.json";
interface StoryBinding {
  id: string;
  sourceId: string;
  url: string;
  inputDigest: string;
  captureSha256: string;
}
type Assessment = ReturnType<typeof assessScreening>;
export interface ReviewArtifact {
  schemaVersion: 2;
  itemId: string;
  sourceUrl: string;
  captureSha256: string;
  rubricVersion: string;
  reviewedAt: string;
  status: "pass" | "reject" | "hold";
  reason: string;
  ownerProfile: { revisions: number; labels: number; signals: number };
  summary?: Assessment;
  full?: Assessment;
  original: TextVersion;
  czech?: PreparedCzechEdition;
  receipts: { purpose: ModelCall["purpose"]; attempt: ModelCall["attempt"]; usageId: string }[];
}

function requirePublisherCanonical(capture: Buffer, url: string, route: ArticleRoute) {
  const document = parseHtml(new TextDecoder("utf-8", { fatal: true }).decode(capture));
  const canonicals = elements(document, element => element.name === "link" &&
    element.attribs.rel?.toLowerCase().split(/\s+/).includes("canonical"));
  const declaration = canonicals[0];
  const head = declaration?.parent;
  const html = head?.parent;
  const href = declaration?.attribs.href;
  if (canonicals.length !== 1 || !head || !isElement(head) || head.name !== "head" ||
      !html || !isElement(html) || html.name !== "html" || html.parent !== document ||
      !href || normalizeArticleUrl(href, route)?.href !== url) {
    throw new Error("Saved capture requires one matching publisher canonical URL");
  }
}

async function prepare(writer: PublicationWriter, binding: StoryBinding, capture: Buffer, profile: TasteProfile) {
  if (createHash("sha256").update(capture).digest("hex") !== binding.captureSha256) {
    throw new Error("Saved article capture failed SHA-256 verification");
  }
  const route = pilots.find(pilot => pilot.source.id === binding.sourceId);
  const { item, candidate, publisher } = await writer.editorialContext(binding.id);
  if (!route || item.stage !== "prefiltered" || item.inputDigest !== binding.inputDigest ||
      candidate.sourceId !== binding.sourceId || candidate.publisherId !== route.publisher.id ||
      candidate.url !== binding.url || !await writer.getEnabledDiscoverySource(candidate.sourceId) ||
      !await writer.isEnabledPublisher(candidate.publisherId)) {
    throw new Error("Selected queue item no longer matches the review binding");
  }
  requirePublisherCanonical(capture, binding.url, route);
  const extracted = extractArticle(capture, new URL(binding.url), route);
  if (extracted.kind !== "whole" || extracted.original.sourceUrl !== binding.url ||
      extracted.original.language !== candidate.language) {
    throw new Error("Saved capture did not yield the selected complete original");
  }
  const { language, headline, perex, paragraphs, captions } = extracted.original;
  const original = { language, headline, perex, paragraphs, captions };
  completeText(original);
  const ownerEvidence = profile.tagSignals.slice(0, 12).map(({ tag, direction, support, total }) =>
    JSON.stringify({ tag, ratings: direction, matching: support, total }));
  const common = { subjectId: item.id, publisher, sourceUrl: binding.url, language: candidate.language, ownerEvidence };
  const fullDigest = digest([binding.captureSha256, original]);
  const summary: ScreeningInput = { ...common, stage: "summary", inputDigest: item.inputDigest,
    headline: candidate.headline, perex: candidate.description ?? candidate.headline };
  const full: ScreeningInput = { ...common, ...original, stage: "full", inputDigest: fullDigest };
  // Validate both snapshots before there is any billable work.
  return { item, original, summary, full, fullDigest, ownerEvidence, summaryPrompt: screeningRequest(summary),
    fullPrompt: screeningRequest(full) };
}

function writeArtifact(filename: string, value: ReviewArtifact) {
  const temp = filename + "." + randomUUID() + ".tmp";
  writeFileSync(temp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600, flag: "wx", flush: true });
  try { linkSync(temp, filename); } finally { unlinkSync(temp); }
}

export async function reviewOne(options: {
  writer: PublicationWriter;
  model: EditorialModel;
  binding: StoryBinding;
  capture: Buffer;
  profile: TasteProfile;
  artifactPath: string;
  now?: () => number;
}) {
  const { writer, model, binding, capture, profile, artifactPath, now = Date.now } = options;
  if (lstatSync(artifactPath, { throwIfNoEntry: false })) throw new Error("Private review artifact already exists");
  const input = await prepare(writer, binding, capture, profile);
  const lease = 180_000;
  const fence = await writer.claim({ job: "private-one-story-review", owner: randomUUID(), ttlMs: lease, dueAt: now() });
  if (!fence) throw new Error("Private review is already active");
  try {
    if (lstatSync(artifactPath, { throwIfNoEntry: false })) throw new Error("Private review artifact already exists");
    const result = await assessOne(fence);
    writeArtifact(artifactPath, result);
    await writer.finishClaim(fence, result.status === "hold" ? "hold" : "success", 1, result.reason);
    return result;
  } catch (error) {
    await writer.finishClaim(fence, "failure", 0, "private-review-interrupted").catch(() => undefined);
    throw error;
  }

  async function assessOne(fence: Fence) {
    const artifact: ReviewArtifact = { schemaVersion: 2, itemId: binding.id, sourceUrl: binding.url,
      captureSha256: binding.captureSha256, rubricVersion, reviewedAt: new Date(now()).toISOString(),
      status: "hold", reason: "summary-unavailable", original: input.original, ownerProfile: { revisions: profile.revisionCount,
        labels: profile.labelCount, signals: input.ownerEvidence.length }, receipts: [] };
    const subject = "private-one-story-v2/" + binding.id + "/" + binding.inputDigest + "/" + binding.captureSha256;
    const draftSubject = (input: string) => subject + "/" + hash(input);
    let phase: "summary" | "full" | "translation" | "fidelity" = "summary";

    async function request(purpose: typeof phase, prompt: ModelCall["prompt"], attempt: ModelCall["attempt"]) {
      phase = purpose;
      await writer.heartbeat(fence, lease);
      const response = await model.request(fence, {
        purpose, prompt, attempt, item: input.item,
        subject: purpose === "translation" || purpose === "fidelity" ? draftSubject(prompt.input) : subject + "/" + rubricVersion,
      });
      artifact.receipts.push({ purpose, attempt, usageId: response.usageId });
      return response;
    }

    async function screen(stage: "summary" | "full", evidence: ScreeningInput, prompt: ModelCall["prompt"]) {
      const first = await request(stage, prompt, 0);
      const assessed = assessScreening(evidence, first.output, { ...first, id: "private-" + first.usageId, attempt: 0 });
      if (!assessed.canEscalate || !model.strongerModel) return assessed;
      const second = await request(stage, prompt, 1);
      return assessScreening(evidence, second.output, { ...second, id: "private-" + second.usageId, attempt: 1 });
    }

    try {
      artifact.summary = await screen("summary", input.summary, input.summaryPrompt);
      if (artifact.summary.review.decision !== "pass" && !artifact.summary.needsFullText) {
        artifact.status = artifact.summary.review.decision;
        artifact.reason = "summary-" + artifact.status;
        return artifact;
      }
      artifact.full = await screen("full", input.full, input.fullPrompt);
      if (artifact.full.review.decision !== "pass") {
        artifact.status = artifact.full.review.decision;
        artifact.reason = "full-" + artifact.status;
        return artifact;
      }
      phase = "translation";
      artifact.czech = await writeCzechEdition({ original: input.original, extractionId: "private-" + input.fullDigest,
        extractionDigest: input.fullDigest, fullReviewId: artifact.full.review.id, id: "private-cs-edition-v2-" + binding.id },
      { strongerModel: model.strongerModel, request,
        hasPriorRequest: (purpose, input, attempt) => writer.hasEditorialUsage([editorialRequestIdentity(draftSubject(input), purpose, attempt).requestId]) });
      artifact.status = "pass";
      artifact.reason = "full-review-and-czech-edition-passed";
    } catch (error) {
      // The private preview preserves any completed assessment and uses an
      // operator-safe reason for failures. The shared journal keeps liability.
      artifact.reason = phase + (error instanceof EditorialBudgetPause ? "-budget-paused" : "-unavailable");
    }
    return artifact;
  }
}

function readProfile() {
  const path = process.env.DOBROVINKY_EDITORIAL_DB ?? ".local/editorial/ratings.sqlite";
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) throw new Error("Owner ratings database is unavailable");
  const ratings = openRatings(path);
  try { return buildProfile(ratings.revisions()); } finally { ratings.close(); }
}

function readPrivateFile(filename: string, maximumBytes: number) {
  const fd = openSync(localDirectory + "/" + filename, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > maximumBytes || (stat.mode & 0o077) !== 0 ||
        (process.getuid && stat.uid !== process.getuid())) throw new Error("Invalid private review input file");
    return readFileSync(fd);
  } finally { closeSync(fd); }
}

function readSelection(): StoryBinding {
  const value: unknown = JSON.parse(readPrivateFile("selection.json", 10_000).toString("utf8"));
  const isDigest = (part: unknown): part is string => typeof part === "string" && /^[a-f0-9]{64}$/.test(part);
  if (!matchesKeys(value, ["schemaVersion", "id", "sourceId", "url", "inputDigest", "captureSha256"]) ||
      value.schemaVersion !== 1 || !isDigest(value.id) || !isDigest(value.inputDigest) || !isDigest(value.captureSha256) ||
      typeof value.sourceId !== "string" || typeof value.url !== "string" || value.url.length > 4096) {
    throw new Error("Invalid private review selection");
  }
  const { id, sourceId, url, inputDigest, captureSha256 } = value;
  return { id, sourceId, url, inputDigest, captureSha256 };
}

function requiredEnvironment(name: string) {
  const value = process.env["DOBROVINKY_" + name];
  if (!value?.trim()) throw new Error("Missing DOBROVINKY_" + name);
  return value;
}

async function run(args: string[]) {
  const { values } = parseArgs({ args, options: { file: { type: "string" }, check: { type: "boolean" } } });
  if ((values.file && resolve(values.file) !== resolve(database)) || !lstatSync(database, { throwIfNoEntry: false })?.isFile()) {
    throw new Error("Use the existing local direct-news queue at " + database);
  }
  const writer = createWriter({ kind: "local", filename: database });
  try {
    const selected = readSelection();
    const capture = readPrivateFile("article.html", 2_000_000);
    const profile = readProfile();
    const rates = readModelRates(process.env.DOBROVINKY_MODEL_RATES_FILE ?? localDirectory + "/model-rates.json");
    if (rates.primary.expiresAt <= Date.now() + 15_000 || (rates.stronger && rates.stronger.expiresAt <= Date.now() + 15_000)) {
      throw new Error("Private review model price card has expired");
    }
    if (values.check) {
      const input = await prepare(writer, selected, capture, profile);
      console.log(JSON.stringify({ itemId: selected.id, queueStage: input.item.stage, sourceUrl: selected.url,
        captureSha256: selected.captureSha256, paragraphs: input.original.paragraphs.length, captions: input.original.captions.length,
        ownerRatingRevisions: profile.revisionCount, ownerLabels: profile.labelCount, ownerSignals: input.ownerEvidence.length,
        model: rates.primary.model, maxOutputTokens: rates.primary.maxOutputTokens,
        rateValidUntil: new Date(rates.primary.expiresAt).toISOString(), artifactPath }, null, 2));
      return;
    }
    const model = createEditorialModel({ writer, apiKey: requiredEnvironment("OPENAI_API_KEY"),
      projectId: requiredEnvironment("OPENAI_PROJECT_ID"), ...rates,
      journalPath: process.env.DOBROVINKY_JOURNAL_PATH ?? localDirectory + "/attempts.ndjson" });
    const result = await reviewOne({ writer, model, binding: selected, capture, profile, artifactPath });
    console.log(JSON.stringify({ status: result.status, reason: result.reason, artifactPath }));
    if (result.reason.endsWith("-unavailable") || result.reason.endsWith("-budget-paused")) process.exitCode = 1;
  } finally { writer.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void run(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Private one-story review failed");
    process.exitCode = 1;
  });
}
