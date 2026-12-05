import { sourceOffJokes } from "./jokes";
import {
  eligibleReleaseAt, featuredCardLimit, featureHourMs, featureLookbackMs, nextReleaseTime,
  pragueDay, releaseGapMs, seniorTopic, seniorTopInterest,
} from "../feed/release-clock";
import { recentDisplayCount, sameImage, stockCooldownMs } from "../images/reuse";
import { httpsUrl } from "../ingestion/network-policy";
import { CzechEditionNotice, editorialRubricVersion, needsFullArticle } from "./editorial-evidence";
import type { Row, Session } from "./connection";
import { liveObjectBytes, verifyProjectedRenditionCapacity, verifyReleaseMediaCapacity } from "./accounting";
import { assertCurrentItem, computeExtractionDigest, itemRow, recordReview } from "./discovery";
import { imageRenditionEvidenceV1, insertPublishedMediaGrant } from "./published-media";
import {
  array, checkDigest, completeText, DbError, digest, emitChange, expectChange, first, https,
  integer, nonempty, num, optionalNum, optionalStr, parse, required, siteState, str,
} from "./store";
import { illustrativeImageCaption, renditionByteCaps, renditionRoles } from "./types";
import type {
  ArticlePreparation, CategoryInput, ExtractionMedia, HoldArticleInput, ImageCommitInput, ImageInput, ImageUse, PublicArticle, PublicImage, PreparedCzechEdition, PreparedTranslation, ReleaseInput,
  ScheduleInput, TextVersion, WithdrawalIntent, WithdrawalReceipt,
} from "./types";

function slug(value: string) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) || value.length > 128) throw new DbError("Invalid slug", 400);
  return value;
}

export async function putCategory(tx: Session, now: number, input: CategoryInput) {
  const id = nonempty(input.id, "category ID");
  const parent = input.parentId ?? null;
  if (parent) {
    if (!await first(tx, "SELECT 1 FROM category WHERE id=? AND active>=?", [parent, Number(input.active)])) {
      throw new DbError("Category parent is absent or inactive");
    }
    if (parent === id || await first(tx, "SELECT 1 FROM category_ancestor WHERE category_id=? AND ancestor_id=?", [parent, id])) {
      throw new DbError("Category cycle");
    }
  }
  const existing = await first(tx, "SELECT * FROM category WHERE id=?", [id]);
  if (existing?.slug === input.slug && existing?.label === input.label && existing?.parent_id === parent &&
      existing?.active === Number(input.active)) return false;
  if (!input.active && (await first(tx, "SELECT 1 FROM category WHERE parent_id=? AND active=1", [id]) ||
      await first(tx, "SELECT 1 FROM public_category_member WHERE category_id=?", [id]))) {
    throw new DbError("Category still has visible dependents");
  }
  if (existing && existing.slug !== input.slug) throw new DbError("Category slug is immutable");
  await tx.run(`INSERT INTO category VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    label=excluded.label,parent_id=excluded.parent_id,active=excluded.active`,
    [id, slug(input.slug), nonempty(input.label, "category label"), parent, Number(input.active)]);
  await tx.run("DELETE FROM category_ancestor");
  await tx.run(`WITH RECURSIVE chain(category_id,ancestor_id) AS (
    SELECT id,id FROM category UNION ALL SELECT h.category_id,c.parent_id FROM chain h
    JOIN category c ON c.id=h.ancestor_id WHERE c.parent_id IS NOT NULL
    ) INSERT INTO category_ancestor SELECT * FROM chain`);
  if (input.active) {
    await tx.run(`INSERT INTO public_category VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      label=excluded.label,parent_id=excluded.parent_id`, [id, input.slug, input.label, parent]);
  } else {
    await tx.run("DELETE FROM public_category WHERE id=?", [id]);
  }
  if (existing?.active === 1 || input.active) {
    await tx.run("DELETE FROM public_category_member");
    await tx.run(`INSERT INTO public_category_member
      SELECT c.ancestor_id,a.id,a.release_seq FROM public_article a JOIN category_ancestor c ON c.category_id=a.category_id
      JOIN public_category v ON v.id=c.ancestor_id`);
    await emitChange(tx, now, "categories", { categoryIds: [id], visibility: Boolean(existing?.active) });
  }
  return true;
}

async function loadRenditions(tx: Session, imageId: string) {
  return tx.query(`SELECT r.role,r.object_key,r.url,r.digest,r.bytes,r.width,r.height,r.recipe_version,r.delivery_origin
    FROM rendition r JOIN stored_object o ON o.key=r.object_key
    WHERE r.image_id=? AND r.verified=1 AND o.state='ready' AND o.digest=r.digest AND o.bytes=r.bytes ORDER BY r.role`, [imageId]);
}

export function validateMediaDeliveryOrigin(origin: string) {
  const url = new URL(https(origin, "media delivery origin"));
  if (url.origin !== origin) throw new DbError("Invalid media delivery origin", 400);
  return origin;
}

export function validateMediaDeliveryBase(base: string) {
  const url = new URL(https(base, "media delivery base"));
  const path = base.slice(url.origin.length);
  // Restrict path segments to literal unreserved characters; URLs must serialize exactly.
  if (url.origin + (url.pathname === "/" ? "" : url.pathname) !== base ||
      (path !== "" && (!/^\/(?:[A-Za-z0-9_~-]+(?:\.[A-Za-z0-9_~-]+)*)(?:\/[A-Za-z0-9_~-]+(?:\.[A-Za-z0-9_~-]+)*)*$/.test(path)))) {
    throw new DbError("Invalid media delivery base", 400);
  }
  return base;
}

export function assertDeliveryUrl(origin: string, url: string, digest: string, role: string) {
  if (!renditionRoles.includes(role as typeof renditionRoles[number]) ||
      url !== `${validateMediaDeliveryBase(origin)}/${checkDigest(digest)}/${role}.webp`) {
    throw new DbError("Invalid rendition delivery URL", 400);
  }
}

async function assertManifestDelivery(tx: Session, imageId: string, manifest: Row[], legacyOrigin?: string) {
  for (const rendition of manifest) {
    const origin = optionalStr(rendition, "delivery_origin");
    const designated = origin ?? legacyOrigin;
    if (!designated) throw new DbError("Rendition delivery origin has not been verified");
    const role = str(rendition, "role");
    assertDeliveryUrl(designated, str(rendition, "url"), str(rendition, "digest"), role);
    if (origin === null) {
      await expectChange(tx, "UPDATE rendition SET delivery_origin=? WHERE image_id=? AND role=? AND delivery_origin IS NULL",
        [designated, imageId, role]);
    }
  }
}

export class ImageCandidateConflict extends DbError {}

const storyAltPrefix = "image-story-alt=";
const imageColumns = ["id","origin","source_id","item_id","source_page_url","asset_url","normalized_url","digest","dhash",
    "width","height","focal_x","focal_y","credit","creator","license","license_url","illustration","alt","family"];

function imageFields(image: ImageInput, alt: string) {
  return [image.id, image.origin, image.sourceId, image.itemId ?? null, https(image.sourcePageUrl, "image source page"),
    https(image.assetUrl, "image asset"), https(image.normalizedUrl, "normalized image URL"), checkDigest(image.digest),
    image.dHash, integer(image.width, "image width", 1), integer(image.height, "image height", 1),
    image.focalX, image.focalY, nonempty(image.credit, "image credit", 1024), image.creator ?? null, image.license ?? null,
    image.licenseUrl ? https(image.licenseUrl, "image license") : null, Number(image.illustration),
    nonempty(alt, "asset alt", 1024), nonempty(image.family, "image family")];
}

function assetAlt(image: ImageInput, existing: Row | undefined, storyReview: boolean) {
  return existing && storyReview && image.origin !== "publisher" ? str(existing, "alt") : image.alt;
}

export async function checkImageAssignment(tx: Session, image: ImageInput) {
  const existing = await first(tx, "SELECT * FROM image WHERE id=?", [image.id]);
  if (!existing) return false;
  const fields = imageFields(image, assetAlt(image, existing, true));
  return imageColumns.some((column, index) => existing[column] !== fields[index]);
}

export async function commitImage(tx: Session, input: ImageCommitInput, origin: string | undefined, now: number) {
  if (!origin) throw new DbError("Configure a trusted media delivery origin");
  const { image, item, renditions } = input;
  const review = input.selection ? {
    ...input.review,
    flags: [
      ...input.review.flags.filter(flag => !flag.startsWith(storyAltPrefix)),
      storyAltPrefix + nonempty(input.selection.storyAlt, "reviewed story alt", 1024),
    ],
  } : input.review;
  const sourceItem = await itemRow(tx, item.id);
  assertCurrentItem(sourceItem, item);
  if (item.stage !== "full-passed") throw new DbError("Image review requires a full-text pass");
  if (image.origin === "publisher" && image.itemId !== item.id) throw new DbError("Publisher image does not own this item");
  const source = await first(tx, "SELECT kind,config_revision FROM source WHERE id=? AND enabled=1", [image.sourceId]);
  if (!source) throw new ImageCandidateConflict("Image source is disabled");
  if (input.selection) {
    const expectedKind = image.origin === "publisher"
      ? (source.kind === "news" || source.kind === "link") && image.sourceId === sourceItem.source_id
      : source.kind === "image";
    if (!expectedKind || source.config_revision !== input.selection.sourceRevision) throw new ImageCandidateConflict("Stale image source policy");
    const conflict = await inspectImageCandidate(tx, now, image, input.selection.categoryId);
    if (conflict) throw new ImageCandidateConflict(conflict);
    await verifyProjectedRenditionCapacity(tx, now, renditions.map(r => ({ key: r.objectKey, bytes: r.bytes })));
  }
  if (renditions.length !== renditionRoles.length || renditionRoles.some(role => renditions.filter(r => r.role === role).length !== 1)) {
    throw new DbError("Exactly five logical rendition roles are required", 400);
  }
  const existing = await first(tx, "SELECT * FROM image WHERE id=?", [image.id]);
  const fields = imageFields(image, assetAlt(image, existing, Boolean(input.selection)));
  if (existing) {
    if (imageColumns.some((column, index) => existing[column] !== fields[index])) {
      throw new ImageCandidateConflict("Image identity already binds different metadata");
    }
  } else {
    await tx.run(`INSERT INTO image (${imageColumns.join(",")}) VALUES (${fields.map(() => "?").join(",")})`, fields);
  }
  for (const rendition of renditions) {
    assertDeliveryUrl(origin, rendition.url, rendition.digest, rendition.role);
    const object = await first(tx, "SELECT * FROM stored_object WHERE key=? AND state='ready'", [rendition.objectKey]);
    if (!object || object.digest !== rendition.digest || object.bytes !== rendition.bytes) throw new DbError("Verified physical object required");
    const values = [rendition.objectKey, rendition.url, rendition.digest,
      integer(rendition.bytes, "rendition bytes", 1, renditionByteCaps[rendition.role]), integer(rendition.width, "rendition width", 1),
      integer(rendition.height, "rendition height", 1), nonempty(rendition.recipeVersion, "rendition recipe"), origin];
    const old = await first(tx, "SELECT * FROM rendition WHERE image_id=? AND role=?", [image.id, rendition.role]);
    if (old) {
      if (["object_key","url","digest","bytes","width","height","recipe_version","delivery_origin"].some((col, i) => old[col] !== values[i])) {
        throw new ImageCandidateConflict("Logical rendition role already has an immutable assignment");
      }
    } else {
      await tx.run(`INSERT INTO rendition (image_id,role,object_key,url,digest,bytes,width,height,recipe_version,delivery_origin,verified)
        VALUES (?,?,?,?,?,?,?,?,?,?,1)`, [image.id, rendition.role, ...values]);
    }
  }
  const manifest = await loadRenditions(tx, image.id);
  const target = imageRenditionEvidenceV1(item.inputDigest, image.id, image.digest, manifest);
  const prior = input.selection && await first(tx, "SELECT digest,item_id,stage,decision,flags FROM review WHERE id=?", [review.id]);
  if (prior) {
    if (prior.item_id !== item.id || prior.stage !== "image" || prior.digest !== target ||
        prior.decision !== review.decision || prior.flags !== JSON.stringify(review.flags)) {
      throw new DbError("Image review idempotency conflict");
    }
  } else {
    await recordReview(tx, item.id, "image", target, review);
  }
  return { imageId: image.id, imageReviewId: review.id, decision: review.decision };
}

function text(row: Row): TextVersion {
  return { language: str(row, "language"), headline: str(row, "headline"), perex: str(row, "perex"),
    paragraphs: parse(row, "paragraphs"), captions: parse(row, "captions") };
}

function isCzech(language: string) { return language.split("-")[0].toLowerCase() === "cs"; }

function fromTranslation(original: TextVersion, translation: TextVersion) {
  completeText(translation);
  if (!isCzech(translation.language) || original.paragraphs.length !== translation.paragraphs.length ||
      original.captions.length !== translation.captions.length) throw new DbError("Whole Czech translation must match original structure");
}

type TranslationEvidence = TextVersion & Pick<PreparedTranslation,
  "extractionId" | "extractionDigest" | "fullReviewId" | "model" | "modelVersion">;

export function computeTranslationEvidenceDigest(input: TranslationEvidence) {
  return digest([input.extractionId, input.extractionDigest, input.fullReviewId, input.language, input.headline,
    input.perex, input.paragraphs, input.captions, input.model, input.modelVersion]);
}

export function computeEditionEvidenceDigest(input: TranslationEvidence & { scope: "full" | "shortened" }) {
  return digest([computeTranslationEvidenceDigest(input), input.scope]);
}

function assertTranslationEvidence(input: TranslationEvidence & { fidelityDigest: string }, extraction: Row, reviewId: string) {
  if (input.extractionId !== extraction.id || input.extractionDigest !== extraction.digest ||
      input.fullReviewId !== reviewId || input.fidelityDigest !== computeTranslationEvidenceDigest(input)) {
    throw new DbError("Translation fidelity evidence does not match the current extraction, full review, and payload");
  }
}

async function assertFidelityReceipt(tx: Session, receiptId: string | null | undefined, fingerprint: string) {
  if (receiptId === undefined || receiptId === null) return;
  if (!await first(tx, `SELECT 1 FROM llm_usage WHERE request_id=? AND purpose='fidelity'
    AND status='confirmed' AND evidence_digest=? AND actual_other<=max_other
    AND actual_input<=max_input AND actual_output<=max_output AND actual_cost<=bound`, [receiptId, fingerprint])) {
    throw new DbError("Matching confirmed fidelity receipt required");
  }
}

type EditionEvidence = TranslationEvidence & Pick<PreparedCzechEdition, "scope" | "fidelityDigest" | "fidelityUsageId">;

async function assertEditionEvidence(tx: Session, edition: EditionEvidence, original: TextVersion, extraction: Row, fullReviewId: string) {
  completeText(edition);
  if (!isCzech(edition.language) || edition.captions.length !== original.captions.length ||
      (edition.scope !== "full" && edition.scope !== "shortened") ||
      edition.extractionId !== extraction.id || edition.extractionDigest !== extraction.digest ||
      edition.fullReviewId !== fullReviewId || edition.fidelityDigest !== computeEditionEvidenceDigest(edition)) {
    throw new DbError("Czech edition evidence does not match the current original and full review");
  }
  const receipt = nonempty(edition.fidelityUsageId, "Czech edition fidelity receipt");
  await assertFidelityReceipt(tx, receipt, edition.fidelityDigest);
  const assessment = await first(tx, `SELECT 1 FROM editorial_model_result WHERE usage_id=?
    AND json_extract(response_json, '$.decision')='pass' AND json_type(response_json, '$.issues')='array'
    AND json_array_length(response_json, '$.issues')=0`, [receipt]);
  if (!assessment) throw new DbError("Czech edition fidelity assessment did not pass");
}

async function assertReviews(tx: Session, item: Row, image: Row, ids: { summary: string; full: string; image: string }) {
  const manifest = await loadRenditions(tx, str(image, "id"));
  if (manifest.length !== renditionRoles.length || image.enabled !== 1 ||
      (image.origin === "publisher" && image.item_id !== item.id)) throw new DbError("Image is incomplete, disabled, or assigned to another article");
  const inputs = [
    ["summary", str(item, "content_digest"), ids.summary],
    ["full", str(item, "stage_digest"), ids.full],
    ["image", imageRenditionEvidenceV1(str(item, "stage_digest"), str(image, "id"), str(image, "digest"), manifest), ids.image],
  ];
  let alt = str(image, "alt");
  let fullRubricVersion = "";
  for (const [stage, target, id] of inputs) {
    const row = await first(tx, `SELECT decision,raw_decision,stress,flags,reasons,rubric_version FROM review
      WHERE id=? AND item_id=? AND stage=? AND digest=?`, [id, str(item, "id"), stage, target]);
    if (!row || (row.decision !== "pass" && !(stage === "summary" && needsFullArticle({
      decision: str(row, "decision"), rawDecision: str(row, "raw_decision"), stress: optionalNum(row, "stress"),
      flags: parse<string[]>(row, "flags"), reasons: parse<string[]>(row, "reasons"), rubricVersion: str(row, "rubric_version"),
    }, str(item, "source_id"))))) throw new DbError(`Missing qualifying ${stage} review of current inputs`);
    if (stage === "full") fullRubricVersion = str(row, "rubric_version");
    if (stage === "image") {
      const storyAlt = parse<string[]>(row, "flags").find(flag => flag.startsWith(storyAltPrefix));
      if (storyAlt !== undefined) alt = nonempty(storyAlt.slice(storyAltPrefix.length), "reviewed story alt", 1024);
    }
  }
  return { manifest, alt, fullRubricVersion };
}

async function imageRow(tx: Session, imageId: string) {
  return required(await first(tx, `SELECT i.*,s.enabled FROM image i JOIN source s ON s.id=i.source_id WHERE i.id=?`,
    [imageId]), "Unknown prepared image");
}

export async function prepareArticle(tx: Session, input: ArticlePreparation) {
  const { item, translation, edition } = input;
  if (await first(tx, "SELECT 1 FROM admin_action WHERE target_kind='article' AND target_id=?", [input.id])) {
    throw new DbError("Article has a withdrawal tombstone");
  }
  const sourceItem = await itemRow(tx, item.id);
  assertCurrentItem(sourceItem, item);
  if (item.clusterId !== sourceItem.cluster_id) throw new DbError("Stale source item cluster");
  if (item.stage !== "full-passed") throw new DbError("Preparation requires an accepted full-text review");
  const approved = required(await first(tx, `SELECT * FROM extraction WHERE item_id=? AND digest=? AND adapter_version=?
    AND outcome='clean' ORDER BY id LIMIT 1`, [item.id, item.inputDigest, str(sourceItem, "current_adapter")]), "Clean extraction is missing");
  const original = text(approved);
  completeText(original);
  if (edition) {
    if (translation || edition.semanticFidelity !== "pass" || edition.deterministicFidelity !== "pass") {
      throw new DbError("A verified Czech edition is required");
    }
    await assertEditionEvidence(tx, edition, original, approved, input.fullReviewId);
  } else if (isCzech(original.language)) {
    if (translation) throw new DbError("Native Czech articles have one original only");
  } else {
    if (!translation || translation.semanticFidelity !== "pass" || translation.deterministicFidelity !== "pass") {
      throw new DbError("A verified whole Czech translation is required");
    }
    fromTranslation(original, translation);
    assertTranslationEvidence(translation, approved, input.fullReviewId);
    await assertFidelityReceipt(tx, translation.escalationUsageId, translation.fidelityDigest);
  }
  const image = await imageRow(tx, input.imageId);
  const { manifest, fullRubricVersion } = await assertReviews(tx, sourceItem, image,
    { summary: input.summaryReviewId, full: input.fullReviewId, image: input.imageReviewId });
  if (fullRubricVersion === editorialRubricVersion && !edition) throw new DbError("Current editorial review requires a Czech edition");
  await assertManifestDelivery(tx, input.imageId, manifest);
  if (!await first(tx, "SELECT 1 FROM category WHERE id=? AND active=1", [input.categoryId])) throw new DbError("Article category is inactive");
  await tx.run(`INSERT INTO article (id,slug,cluster_id,item_id,extraction_id,category_id,image_id,publisher_id,summary_review_id,
    full_review_id,image_review_id,item_revision,policy_version,source_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [nonempty(input.id, "article ID"), slug(input.slug), item.clusterId, item.id, str(approved, "id"), input.categoryId, input.imageId,
      str(sourceItem, "publisher_id"), input.summaryReviewId, input.fullReviewId, input.imageReviewId,
      integer(item.revision + 1, "prepared item revision"), nonempty(input.policyVersion, "policy version"), optionalNum(approved, "published_at")]);
  const base = [str(approved, "id"), str(approved, "digest")];
  const originalId = nonempty(input.originalId, "original version ID");
  await tx.run(`INSERT INTO article_version
    (id,article_id,language,role,headline,perex,paragraphs,captions,extraction_id,extraction_digest)
    VALUES (?,?,?,'original',?,?,?,?,?,?)`,
    [originalId, input.id, original.language, original.headline, original.perex, JSON.stringify(original.paragraphs),
      JSON.stringify(original.captions), ...base]);
  if (translation) {
    await tx.run(`INSERT INTO article_version
      (id,article_id,language,role,headline,perex,paragraphs,captions,extraction_id,extraction_digest,original_version_id,
        translation_model,translation_version,deterministic_fidelity,semantic_fidelity,escalation_usage_id,
        fidelity_digest,fidelity_full_review_id)
      VALUES (?,?,?,'translation',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [nonempty(translation.id, "translation version ID"), input.id, translation.language, translation.headline,
        translation.perex, JSON.stringify(translation.paragraphs), JSON.stringify(translation.captions), ...base,
        originalId, nonempty(translation.model, "translation model"), nonempty(translation.modelVersion, "translation version"),
        translation.deterministicFidelity, translation.semanticFidelity, translation.escalationUsageId ?? null,
        translation.fidelityDigest, translation.fullReviewId]);
  }
  if (edition) {
    const { language, headline, perex, paragraphs, captions } = edition;
    await tx.run(`INSERT INTO czech_edition
      (id,article_id,original_version_id,scope,payload,model,model_version,fidelity_usage_id,fidelity_digest,full_review_id)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, [nonempty(edition.id, "Czech edition ID"), input.id, originalId, edition.scope,
      JSON.stringify({ language, headline, perex, paragraphs, captions }), nonempty(edition.model, "Czech edition model"),
      nonempty(edition.modelVersion, "Czech edition version"), edition.fidelityUsageId, edition.fidelityDigest, edition.fullReviewId]);
  }
  array(input.tags, "article tags");
  for (const tag of new Set(input.tags)) await tx.run("INSERT INTO article_tag VALUES (?,?)", [input.id, tag]);
  await expectChange(tx, "UPDATE source_item SET stage='ready',revision=revision+1 WHERE id=? AND revision=?", [item.id, item.revision]);
  await expectChange(tx, "UPDATE story_cluster SET selected_item_id=?,winner_revision=winner_revision+1 WHERE id=?", [item.id, item.clusterId]);
  return { id: input.id, revision: 0, state: "held" as const };
}

async function loadArticleEvidence(tx: Session, article: Row, mode: "admission" | "history", legacyDeliveryOrigin?: string) {
  const item = await itemRow(tx, str(article, "item_id"));
  const extraction = required(await first(tx, "SELECT * FROM extraction WHERE id=? AND outcome='clean'", [str(article, "extraction_id")]),
    "Clean extraction is missing");
  if (item.stage_digest !== extraction.digest || extraction.item_id !== item.id ||
    item.publisher_id !== article.publisher_id || item.cluster_id !== article.cluster_id || item.source_enabled !== 1 ||
    item.publisher_enabled !== 1 ||
    !await first(tx, "SELECT 1 FROM story_cluster WHERE id=? AND selected_item_id=?", [str(article, "cluster_id"), str(item, "id")])) {
    throw new DbError("Article source or committed provenance changed");
  }
  if (mode === "admission") {
    if (item.stage !== "ready" || item.revision !== article.item_revision || item.current_adapter !== extraction.adapter_version) {
      throw new DbError("Article stage or current source adapter changed");
    }
  } else if (article.state !== "published" || !await first(tx, `SELECT 1 FROM image_use
    WHERE article_id=? AND image_id=? AND release_seq=? AND used_at=? AND category_id=?`,
    [str(article, "id"), str(article, "image_id"), num(article, "release_seq"),
      num(article, "released_at"), str(article, "category_id")])) {
    throw new DbError("Historical article lacks an immutable release record");
  }
  const category = required(await first(tx, "SELECT * FROM public_category WHERE id=?", [str(article, "category_id")]), "Article category is inactive");
  const image = await imageRow(tx, str(article, "image_id"));
  if (await first(tx, `SELECT 1 FROM admin_action WHERE
      (target_kind='article' AND target_id=?) OR (target_kind='publisher' AND target_id=?)
      OR (target_kind='source' AND target_id IN (?,?)) LIMIT 1`,
    [str(article, "id"), str(article, "publisher_id"), str(item, "source_id"), str(image, "source_id")])) {
    throw new DbError("Article or its provenance has a withdrawal tombstone");
  }
  const { manifest, alt, fullRubricVersion } = await assertReviews(tx, item, image, {
    summary: str(article, "summary_review_id"), full: str(article, "full_review_id"), image: str(article, "image_review_id"),
  });
  await assertManifestDelivery(tx, str(image, "id"), manifest, mode === "history" ? legacyDeliveryOrigin : undefined);
  const versions = await tx.query("SELECT * FROM article_version WHERE article_id=? ORDER BY role", [str(article, "id")]);
  const [original, translation] = versions;
  const extracted = text(extraction);
  const extractedDigest = computeExtractionDigest({
    ...extracted, id: str(extraction, "id"), fetchAttemptId: str(extraction, "fetch_attempt_id"),
    adapterVersion: str(extraction, "adapter_version"), bodyDigest: str(extraction, "body_digest"), outcome: "clean",
    byline: optionalStr(extraction, "byline") ?? undefined, publishedAt: optionalNum(extraction, "published_at") ?? undefined,
    sourceUrl: str(extraction, "source_url"), imageCreditUrl: optionalStr(extraction, "image_credit_url") ?? undefined,
    ...((extraction.figures === undefined || extraction.figures === null) ? {} : { figures: parse<ExtractionMedia[]>(extraction, "figures") }),
  });
  if (original?.role !== "original" || original.extraction_id !== extraction.id || original.extraction_digest !== extractedDigest ||
      extraction.digest !== extractedDigest || JSON.stringify(text(original)) !== JSON.stringify(extracted)) {
    throw new DbError("Genuine original is missing or changed");
  }
  completeText(extracted);
  let translated: TextVersion | null = null;
  let edition: { text: TextVersion; scope: PreparedCzechEdition["scope"] } | null = null;
  const storedEdition = await first(tx, "SELECT * FROM czech_edition WHERE article_id=?", [str(article, "id")]);
  if (storedEdition) {
    if (versions.length !== 1 || storedEdition.original_version_id !== original.id) throw new DbError("Czech edition original changed");
    const payload = parse<TextVersion>(storedEdition, "payload");
    const scope = str(storedEdition, "scope") as PreparedCzechEdition["scope"];
    await assertEditionEvidence(tx, { ...payload, scope,
      extractionId: str(original, "extraction_id"), extractionDigest: extractedDigest,
      fullReviewId: str(storedEdition, "full_review_id"), model: str(storedEdition, "model"),
      modelVersion: str(storedEdition, "model_version"), fidelityDigest: str(storedEdition, "fidelity_digest"),
      fidelityUsageId: str(storedEdition, "fidelity_usage_id"),
    }, extracted, extraction, str(article, "full_review_id"));
    edition = { text: payload, scope };
  } else if (fullRubricVersion === editorialRubricVersion) {
    throw new DbError("Current editorial review requires a Czech edition");
  } else if (isCzech(extracted.language)) {
    if (versions.length !== 1) throw new DbError("Native Czech article must contain one original");
  } else {
    if (versions.length !== 2 || translation?.role !== "translation" || translation.original_version_id !== original.id ||
        translation.extraction_id !== extraction.id || translation.extraction_digest !== extractedDigest ||
        translation.semantic_fidelity !== "pass" || translation.deterministic_fidelity !== "pass") {
      throw new DbError("Bound Czech translation is missing or unverified");
    }
    translated = text(translation);
    fromTranslation(extracted, translated);
    const fullReviewId = optionalStr(translation, "fidelity_full_review_id");
    const fidelityDigest = optionalStr(translation, "fidelity_digest");
    const escalation = optionalStr(translation, "escalation_usage_id");
    if (fullReviewId === null || fidelityDigest === null) throw new DbError("Translation fidelity evidence is missing");
    assertTranslationEvidence({
      ...translated, fullReviewId, fidelityDigest,
      extractionId: str(translation, "extraction_id"), extractionDigest: str(translation, "extraction_digest"),
      model: str(translation, "translation_model"), modelVersion: str(translation, "translation_version"),
    }, extraction, str(article, "full_review_id"));
    await assertFidelityReceipt(tx, escalation, fidelityDigest);
  }
  const publisher = required(await first(tx, "SELECT name FROM publisher WHERE id=?", [str(article, "publisher_id")]), "Unknown publisher");
  return { extraction, category, image, manifest, alt, original: extracted, translation: translated, edition, publisher };
}

async function articleRow(tx: Session, id: string) {
  return required(await first(tx, "SELECT * FROM article WHERE id=?", [id]), "Unknown article");
}

export async function holdArticle(tx: Session, input: HoldArticleInput) {
  const revision = integer(input.expectedRevision + 1, "article revision", 1);
  await expectChange(tx, `UPDATE article SET state='held',due_at=NULL,reason=?,revision=?
    WHERE id=? AND state IN ('held','scheduled') AND revision=?`,
    [nonempty(input.reason, "article hold reason"), revision, input.articleId, input.expectedRevision]);
  return { id: input.articleId, revision, state: "held" as const };
}

export async function schedule(tx: Session, input: ScheduleInput) {
  const article = await articleRow(tx, input.articleId);
  if (article.revision !== input.expectedRevision || article.state !== "held" || article.policy_version !== input.policyVersion) {
    throw new DbError("Stale article revision, state, or policy version");
  }
  await loadArticleEvidence(tx, article, "admission");
  await expectChange(tx, `UPDATE article SET state='scheduled',due_at=?,reason=NULL,revision=revision+1 WHERE id=? AND revision=?`,
    [integer(input.dueAt, "due time"), input.articleId, input.expectedRevision]);
  return { id: input.articleId, revision: integer(input.expectedRevision + 1, "article revision"), state: "scheduled" as const };
}

function imageIdentity(row: Row) {
  return { digest: str(row, "digest"), normalizedUrl: str(row, "normalized_url"), dHash: str(row, "dhash") };
}

export async function recentImageUses(tx: Session, since: number, limit: number): Promise<ImageUse[]> {
  const rows = await tx.query(`SELECT i.id,i.digest,i.dhash,i.normalized_url,u.family,u.release_seq,u.used_at,u.category_id
    FROM image_use u JOIN image i ON i.id=u.image_id WHERE u.used_at>=? ORDER BY u.release_seq DESC LIMIT ?`,
    [integer(since, "use start"), integer(limit, "use limit", 1, 3000)]);
  return rows.map(r => ({ imageId: str(r, "id"), digest: str(r, "digest"), dHash: str(r, "dhash"),
    normalizedUrl: str(r, "normalized_url"), family: str(r, "family"), releaseSeq: num(r, "release_seq"),
    usedAt: num(r, "used_at"), categoryId: str(r, "category_id") }));
}

async function imageReuseConflict(tx: Session, now: number, image: Pick<ImageInput, "digest" | "normalizedUrl" | "dHash" | "origin">, id: string) {
  const global = await tx.query(`SELECT i.digest,i.normalized_url,i.dhash FROM public_article p JOIN article a ON a.id=p.id JOIN image i ON i.id=a.image_id WHERE p.delivery_verified=1 ORDER BY p.release_seq DESC LIMIT ?`,
    [recentDisplayCount]);
  if (global.some(previous => sameImage(image, imageIdentity(previous)))) return "Image repeats in the latest 39 releases";
  const scopes = await tx.query("SELECT ancestor_id FROM category_ancestor WHERE category_id=?", [id]);
  for (const scope of scopes) {
    const rows = await tx.query(`SELECT i.digest,i.normalized_url,i.dhash FROM public_category_member m
      JOIN public_article p ON p.id=m.article_id JOIN article a ON a.id=p.id JOIN image i ON i.id=a.image_id
      WHERE p.delivery_verified=1 AND m.category_id=? ORDER BY m.release_seq DESC LIMIT ?`,
      [str(scope, "ancestor_id"), recentDisplayCount]);
    if (rows.some(previous => sameImage(image, imageIdentity(previous)))) return "Image repeats in a category stream";
  }
  if (image.origin === "publisher") return null;
  const cooldown = await tx.query(`SELECT i.digest,i.normalized_url,i.dhash FROM image_use u JOIN image i ON i.id=u.image_id
    WHERE u.used_at>? ORDER BY u.used_at DESC LIMIT 3001`, [now - stockCooldownMs]);
  if (cooldown.length > 3000 || cooldown.some(previous => sameImage(image, imageIdentity(previous)))) return "Pool image cooldown cannot clear";
  return null;
}

export async function inspectImageCandidate(tx: Session, now: number, image: ImageInput, categoryId: string) {
  if (!await first(tx, "SELECT 1 FROM category WHERE id=? AND active=1", [categoryId])) return "Image category is inactive";
  const exact = await first(tx, `SELECT id FROM image WHERE digest=? AND
    (id<>? OR origin<>? OR source_id<>? OR item_id IS NOT ? OR normalized_url<>?)`,
    [image.digest, image.id, image.origin, image.sourceId, image.itemId ?? null, image.normalizedUrl]);
  const publisherOwned = await first(tx, `SELECT id FROM image WHERE normalized_url=? AND id<>?
    AND (origin='publisher' OR ?='publisher') AND (item_id IS NULL OR item_id IS NOT ?)`,
    [image.normalizedUrl, image.id, image.origin, image.itemId ?? null]);
  if (exact || publisherOwned) return "Image fingerprint or publisher asset is assigned elsewhere";
  return imageReuseConflict(tx, now, image, categoryId);
}

async function projectArticle(tx: Session, article: Row, gate: Awaited<ReturnType<typeof loadArticleEvidence>>) {
  const image: PublicImage = {
    id: str(gate.image, "id"), alt: gate.alt, credit: str(gate.image, "credit"),
    sourcePageUrl: str(gate.image, "source_page_url"), creator: optionalStr(gate.image, "creator"),
    license: optionalStr(gate.image, "license"), licenseUrl: optionalStr(gate.image, "license_url"),
    illustration: gate.image.illustration === 1,
    ...(gate.image.illustration === 1 ? { illustrationCaption: illustrativeImageCaption } : {}),
    digest: str(gate.image, "digest"), dHash: str(gate.image, "dhash"),
    normalizedUrl: str(gate.image, "normalized_url"),
    renditions: gate.manifest.map(r => ({ role: str(r, "role") as PublicImage["renditions"][number]["role"],
      url: str(r, "url"), width: num(r, "width"), height: num(r, "height"), digest: str(r, "digest") })),
  };
  const publisher: PublicArticle["publisher"] = { name: str(gate.publisher, "name"), url: str(gate.extraction, "source_url"),
    publishedAt: optionalNum(gate.extraction, "published_at"), byline: optionalStr(gate.extraction, "byline") };
  const czech = gate.edition?.text ?? gate.translation ?? gate.original;
  const hasPublicOriginal = Boolean(gate.translation || (gate.edition && !isCzech(gate.original.language)));
  const notice = hasPublicOriginal
    ? gate.edition ? CzechEditionNotice[gate.edition.scope] : "Český překlad původního článku."
    : null;
  const articleId = str(article, "id");
  const categoryId = str(article, "category_id");
  const releaseSeq = num(article, "release_seq");
  await tx.run(`INSERT INTO public_article (id,slug,category_id,release_seq,released_at,headline,perex,image,publisher,czech,
    original,translation_notice,delivery_verified,edition_scope) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?)`,
    [articleId, str(article, "slug"), categoryId, releaseSeq, num(article, "released_at"), czech.headline, czech.perex,
      JSON.stringify(image), JSON.stringify(publisher), JSON.stringify(czech), hasPublicOriginal ? JSON.stringify(gate.original) : null, notice, gate.edition?.scope ?? null]);
  await tx.run(`INSERT INTO public_category_member SELECT c.ancestor_id,?,? FROM category_ancestor c
    JOIN public_category p ON p.id=c.ancestor_id WHERE c.category_id=?`, [articleId, releaseSeq, categoryId]);
}

export class ReleaseEvidenceChanged extends DbError {}
export class ReleaseCapacityUnavailable extends DbError {}
export class SeniorInterestTooLow extends DbError {}
export class SeniorDailyLimitReached extends DbError {
  constructor(readonly nextDue: number) { super("Senior topic daily limit has been reached"); }
}

const hasSeniorTag = `(EXISTS (SELECT 1 FROM article_tag t WHERE t.article_id=a.id AND t.tag=?)
  OR EXISTS (SELECT 1 FROM json_each(r.tags) WHERE value=?))`;

async function assertSeniorAdmission(tx: Session, now: number, articleId: string) {
  const senior = await first(tx, `SELECT r.interest FROM article a JOIN review r ON r.id=a.full_review_id
    WHERE a.id=? AND ${hasSeniorTag}`, [articleId, seniorTopic, seniorTopic]);
  if (!senior) return;
  if (senior.interest !== seniorTopInterest) throw new SeniorInterestTooLow("Senior topic requires the top interest score");

  const { start, end } = pragueDay(now);
  const released = await first(tx, `SELECT 1 FROM article a JOIN review r ON r.id=a.full_review_id
    WHERE a.released_at>=? AND a.released_at<? AND ${hasSeniorTag} LIMIT 1`, [start, end, seniorTopic, seniorTopic]);
  if (released) throw new SeniorDailyLimitReached(nextReleaseTime(end));
}

export async function publishReady(tx: Session, now: number, input: ReleaseInput) {
  const article = await articleRow(tx, input.articleId);
  if (article.state === "published" && article.revision === input.expectedRevision + 1 && article.policy_version === input.policyVersion) {
    return { id: input.articleId, releaseSeq: num(article, "release_seq"), releasedAt: num(article, "released_at") };
  }
  if (article.state !== "scheduled" || article.revision !== input.expectedRevision || article.policy_version !== input.policyVersion ||
      num(article, "due_at") > now) throw new DbError("Article is stale, not scheduled, or not due");
  const state = await siteState(tx);
  const gap = integer(input.minimumGapMs ?? releaseGapMs, "minimum release gap", releaseGapMs);
  if (eligibleReleaseAt(now, num(article, "due_at"), state.lastReleaseAt, gap) > now) {
    throw new DbError(nextReleaseTime(now) > now ? "Outside the Prague release window" : "Minimum release interval has not elapsed");
  }
  await assertSeniorAdmission(tx, now, input.articleId);
  const gate = await loadArticleEvidence(tx, article, "admission").catch((error: unknown) => {
    if (error instanceof DbError && error.status === 409) throw new ReleaseEvidenceChanged(error.message);
    throw error;
  });
  if (input.dailyLimit) {
    const { tag, utcStart, utcEnd, max } = input.dailyLimit;
    if (integer(utcStart, "taste window start") > now || integer(utcEnd, "taste window end") <= now) throw new DbError("Taste window must cover release");
    if (await first(tx, "SELECT 1 FROM article_tag WHERE article_id=? AND tag=?", [input.articleId, nonempty(tag, "taste tag")])) {
      const count = await first(tx, `SELECT count(*) AS n FROM article a JOIN article_tag t ON t.article_id=a.id
        WHERE t.tag=? AND a.released_at>=? AND a.released_at<?`, [tag, utcStart, utcEnd]);
      if (num(count!, "n") >= integer(max, "taste maximum")) throw new DbError("Daily taste limit reached");
    }
  }
  await verifyReleaseMediaCapacity(tx, now, str(gate.image, "id")).catch((error: unknown) => {
    if (error instanceof DbError && error.status === 409) throw new ReleaseCapacityUnavailable(error.message);
    throw error;
  });
  const imageConflict = await imageReuseConflict(tx, now, {
    ...imageIdentity(gate.image), origin: str(gate.image, "origin") as ImageInput["origin"],
  }, str(article, "category_id"));
  if (imageConflict) throw new ReleaseEvidenceChanged(imageConflict);
  const sequence = integer(state.lastReleaseSeq + 1, "release sequence");
  await expectChange(tx, `UPDATE article SET state='published',released_at=?,release_seq=?,revision=revision+1
    WHERE id=? AND state='scheduled' AND revision=?`, [now, sequence, input.articleId, input.expectedRevision]);
  await tx.run("INSERT INTO image_use VALUES (?,?,?,?,?,?)",
    [str(gate.image, "id"), input.articleId, sequence, now, str(article, "category_id"), str(gate.image, "family")]);
  for (const rendition of gate.manifest) await insertPublishedMediaGrant(tx, rendition);
  await projectArticle(tx, { ...article, release_seq: sequence, released_at: now }, gate);
  await expectChange(tx, "UPDATE site_state SET last_release_seq=?,last_release_at=? WHERE singleton=1", [sequence, now]);
  const categoryIds = (await tx.query("SELECT category_id FROM public_category_member WHERE article_id=? ORDER BY category_id",
    [input.articleId])).map(row => str(row, "category_id"));
  await emitChange(tx, now, "release", { slugs: [str(article, "slug")], categoryIds });
  return { id: input.articleId, releaseSeq: sequence, releasedAt: now };
}

async function rankFeatures(tx: Session, hour: number) {
  const rows = await tx.query(`SELECT p.id,p.category_id,p.release_seq,review.interest,
    i.digest,i.normalized_url,i.dhash,i.width,i.height
    FROM public_article p JOIN article a ON a.id=p.id JOIN review ON review.id=a.full_review_id
    JOIN image i ON i.id=a.image_id WHERE p.delivery_verified=1 AND p.released_at>=? AND p.released_at<?
    ORDER BY review.interest DESC, MIN(i.width,2048)*MIN(i.height,2048) DESC, p.release_seq DESC, p.id`,
  [hour - featureLookbackMs, hour]);
  const featured: Row[] = [];
  const categories = new Set<string>();
  while (featured.length < featuredCardLimit) {
    const compatible = rows.filter(row => !featured.some(previous =>
      previous.id === row.id || sameImage(imageIdentity(previous), imageIdentity(row))));
    const next = compatible.find(row => !categories.has(str(row, "category_id"))) ?? compatible[0];
    if (!next) break;
    featured.push(next);
    categories.add(str(next, "category_id"));
  }
  return featured.map(row => str(row, "id"));
}

export async function featureHour(tx: Session, now: number, hour: number, expectedIds?: string[]) {
  integer(hour, "feature hour");
  if (hour !== Math.floor(now / featureHourMs) * featureHourMs) throw new DbError("Invalid feature hour");
  const exists = await first(tx, "SELECT 1 FROM featured_snapshot WHERE hour=?", [hour]);
  const ids = exists
    ? (await tx.query("SELECT article_id FROM featured WHERE hour=? ORDER BY rank", [hour])).map(row => str(row, "article_id"))
    : await rankFeatures(tx, hour);
  if (expectedIds !== undefined) {
    array(expectedIds, "expected featured IDs");
    if (expectedIds.length !== ids.length || ids.some((id, index) => id !== expectedIds[index])) {
      throw new DbError("Supplied feature IDs differ from the ranked order");
    }
  }
  if (exists) return { created: false, hour, ids };

  await tx.run("INSERT INTO featured_snapshot VALUES (?)", [hour]);
  await tx.run("INSERT INTO public_feature_snapshot VALUES (?)", [hour]);
  for (const [rank, id] of ids.entries()) {
    await tx.run("INSERT INTO featured VALUES (?,?,?)", [hour, rank, id]);
    await tx.run("INSERT INTO public_feature VALUES (?,?,?)", [hour, rank, id]);
  }
  await emitChange(tx, now, "feature");
  return { created: true, hour, ids };
}

async function removeProjection(tx: Session, articleId: string) {
  await tx.run("DELETE FROM featured WHERE article_id=?", [articleId]);
  await tx.run("DELETE FROM public_feature WHERE article_id=?", [articleId]);
  await tx.run("DELETE FROM public_category_member WHERE article_id=?", [articleId]);
  return tx.run("DELETE FROM public_article WHERE id=?", [articleId]);
}

export async function withdraw(tx: Session, now: number, input: WithdrawalIntent, replay = false): Promise<WithdrawalReceipt> {
  const { requestId, actor, targetKind, targetId, reason, publisherDomain } = input;
  nonempty(requestId, "withdrawal request ID");
  nonempty(actor, "operator identity");
  nonempty(targetId, "withdrawal target ID");
  nonempty(reason, "withdrawal reason", 1024);
  if (!["article", "publisher", "source"].includes(targetKind)) throw new DbError("Invalid withdrawal target", 400);
  if (publisherDomain !== undefined) {
    try {
      if (targetKind !== "publisher" || httpsUrl("https://" + publisherDomain + "/").hostname !== publisherDomain) {
        throw new Error("domain");
      }
    } catch { throw new DbError("Invalid withdrawal publisher domain", 400); }
  }
  const payload = digest([actor, targetKind, targetId, reason]);
  const prior = await first(tx, "SELECT payload_digest,receipt FROM admin_action WHERE request_id=?", [requestId]);
  if (prior) {
    if (prior.payload_digest !== payload) throw new DbError("Withdrawal idempotency key conflicts");
    const receipt = parse<WithdrawalReceipt>(prior, "receipt");
    if (publisherDomain !== undefined && receipt.publisherDomain !== publisherDomain) throw new DbError("Withdrawal idempotency key conflicts");
    return receipt;
  }
  const publisher = targetKind === "publisher" ? await first(tx, "SELECT id,domain FROM publisher WHERE id=?", [targetId]) : undefined;
  if (!replay && !(targetKind === "publisher" ? publisher :
    await first(tx, `SELECT 1 FROM ${targetKind} WHERE id=?`, [targetId]))) throw new DbError("Unknown withdrawal target");
  if (publisher && publisherDomain !== undefined && publisher.domain !== publisherDomain) {
    throw new DbError("Withdrawal publisher domain mismatch", 400);
  }
  const domain = publisher ? str(publisher, "domain") : publisherDomain;
  let articles: Row[];
  if (targetKind === "article") {
    articles = await tx.query("SELECT id,slug,category_id FROM article WHERE id=? AND state<>'withdrawn'", [targetId]);
  } else if (targetKind === "publisher") {
    const restored = !publisher && domain ? await first(tx, "SELECT id FROM publisher WHERE domain=?", [domain]) : undefined;
    const affectedId = restored ? str(restored, "id") : targetId;
    await tx.run("UPDATE publisher SET enabled=0 WHERE id=?", [affectedId]);
    await tx.run("UPDATE source_item SET stage='blocked',reason='publisher-off',revision=revision+1 WHERE publisher_id=? AND stage<>'blocked'", [affectedId]);
    articles = await tx.query("SELECT id,slug,category_id FROM article WHERE publisher_id=? AND state<>'withdrawn'", [affectedId]);
  } else {
    await tx.run("UPDATE source SET enabled=0 WHERE id=?", [targetId]);
    await tx.run("UPDATE source_item SET stage='blocked',reason='source-off',revision=revision+1 WHERE source_id=? AND stage<>'blocked'", [targetId]);
    await sourceOffJokes(tx, now, targetId);
    articles = await tx.query(`SELECT a.id,a.slug,a.category_id FROM article a JOIN source_item i ON i.id=a.item_id
      JOIN image m ON m.id=a.image_id WHERE a.state<>'withdrawn' AND (i.source_id=? OR m.source_id=?)`, [targetId, targetId]);
  }
  let affected = 0;
  let categoryIds: string[] = [];
  for (const row of articles) {
    const id = str(row, "id");
    if (targetKind === "article") {
      categoryIds = (await tx.query("SELECT category_id FROM public_category_member WHERE article_id=? ORDER BY category_id", [id]))
        .map(r => str(r, "category_id"));
    }
    affected += await removeProjection(tx, id);
    await tx.run("UPDATE article SET state='withdrawn',withdrawn_at=?,withdrawal_reason=?,revision=revision+1 WHERE id=?", [now, reason, id]);
  }
  const change = await emitChange(tx, now, targetKind === "article" ? "withdraw" : targetKind === "source" ? "source-off" : "publisher-off", {
    visibility: true, slugs: targetKind === "article" && articles[0] ? [str(articles[0], "slug")] : [], categoryIds,
  });
  const receipt: WithdrawalReceipt = { ...input, ...(domain ? { publisherDomain: domain } : {}),
    affectedArticles: affected, at: now, revision: change.revision,
    incarnation: change.incarnation, eventId: change.id };
  await tx.run("INSERT INTO admin_action VALUES (?,?,?,?,?,?,?,?)",
    [requestId, payload, actor, targetKind, targetId, reason, now, JSON.stringify(receipt)]);
  return receipt;
}

export async function projectedLiveBytes(tx: Session, imageId: string) {
  await imageRow(tx, imageId);
  return liveObjectBytes(tx, imageId);
}

export async function rebuildArticleProjections(tx: Session, legacyDeliveryOrigin?: string) {
  await tx.run("DELETE FROM public_feature");
  await tx.run("DELETE FROM public_feature_snapshot");
  await tx.run("INSERT INTO public_feature_snapshot SELECT hour FROM featured_snapshot");
  await tx.run("DELETE FROM public_category_member");
  await tx.run("DELETE FROM public_article");
  const articles = await tx.query(`SELECT a.*,e.language AS extraction_language,EXISTS (
    SELECT 1 FROM article_version v WHERE v.article_id=a.id AND v.role='translation'
    AND v.fidelity_digest IS NOT NULL AND v.fidelity_full_review_id IS NOT NULL
  ) AS has_fidelity_binding FROM article a JOIN extraction e ON e.id=a.extraction_id
  WHERE a.state='published' ORDER BY a.release_seq`);
  for (const row of articles) {
    // Keep the private release history while withholding legacy pairs with no provable fidelity binding.
    if (row.legacy_evidence === 1 && !isCzech(str(row, "extraction_language")) && row.has_fidelity_binding === 0) continue;
    await projectArticle(tx, row, await loadArticleEvidence(tx, row, "history", legacyDeliveryOrigin));
  }
  await tx.run(`INSERT INTO public_feature SELECT f.hour,f.rank,f.article_id FROM featured f
    JOIN public_article a ON a.id=f.article_id`);
}
