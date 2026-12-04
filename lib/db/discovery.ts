import { needsFullArticle, uploadedLinkContextVersion, uploadedLinkNoSummary } from "./editorial-evidence";
import { isPreviousJokeAdapter, JOKE_ADAPTER_VERSION } from "../jokes/adapters";
import { randomUUID } from "node:crypto";
import { blockedArticlePath, scopeFor } from "../ingestion/discovery";
import { httpsUrl, permitted } from "../ingestion/network-policy";
import { redditPermalink } from "../ingestion/reddit-policy";
import { articleFetchScope, articleRouteFor, isRedditOAuthSource, isUploadedLinkSource, linkPublisher,
  redditOAuthSource, uploadedLinkBatchLimit, uploadedLinkSource, type ArticleRoute } from "../ingestion/sources";
import type { Session, Row, Value } from "./connection";
import {
  array, checkDigest, completeText, DbError, digest, expectChange, first, https,
  integer, nonempty, num, optionalNum, optionalStr, parse, placeholders, required, str,
} from "./store";
import type {
  ArticleFetchReceipt, ExtractionInput, ExtractionMedia, IngestionOrigin, ItemStage, PublisherInput, PollCommitInput, PollState, ReviewInput,
  SourceInput, SourceItemInput, SourceItemState, SourceKind, StageCommitInput,
} from "./types";

function configurationWithdrawal(tx: Session, kind: "source" | "publisher", id: string, publisherDomain?: string) {
  return first(tx, `SELECT target_id FROM admin_action WHERE target_kind=? AND
    (target_id=? OR json_extract(receipt,'$.publisherDomain')=?) ORDER BY occurred_at DESC,request_id LIMIT 1`,
    [kind, id, publisherDomain ?? null]);
}

async function configuredEnabled(tx: Session, kind: "source" | "publisher", id: string,
  existing: Row | undefined, next?: boolean, publisherDomain?: string) {
  if (existing?.enabled === 1 && next === false) throw new DbError(`Use a trusted withdrawal to disable a ${kind}`);
  if (existing?.enabled !== 1 && next === true &&
      await configurationWithdrawal(tx, kind, id, publisherDomain)) {
    throw new DbError(`Withdrawn ${kind} requires an explicit reinstatement decision`);
  }
  return next === undefined ? (existing ? num(existing, "enabled") : 0) : Number(next);
}

export async function putPublisher(tx: Session, input: PublisherInput) {
  const { id, domain, language, enabled, revision } = input;
  nonempty(id, "publisher ID");
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/.test(domain)) throw new DbError("Invalid publisher domain", 400);
  const current = await first(tx, "SELECT domain,enabled FROM publisher WHERE id=?", [id]);
  if (current && current.domain !== domain) throw new DbError("Publisher domain is immutable");
  const active = await configuredEnabled(tx, "publisher", id, current, enabled, domain);
  return (await tx.run(`INSERT INTO publisher (id,domain,name,language,enabled,notes,config_revision)
    VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,domain=excluded.domain,
    language=excluded.language,notes=excluded.notes,enabled=excluded.enabled,config_revision=excluded.config_revision
    WHERE excluded.config_revision>publisher.config_revision`,
    [id, domain, nonempty(input.name, "publisher name"), language, active, input.notes ?? null,
      integer(revision, "publisher revision")])) === 1;
}

export async function putSource(tx: Session, input: SourceInput) {
  const current = await first(tx, "SELECT enabled,kind FROM source WHERE id=?", [input.id]);
  if (current && current.kind !== input.kind) throw new DbError("Source kind is immutable");
  const active = await configuredEnabled(tx, "source", input.id, current, input.enabled);
  const exception = input.robotsException;
  if (exception) {
    if (new URL(https(exception.origin, "exception origin")).origin !== exception.origin ||
        !exception.path.startsWith("/")) throw new DbError("Invalid robots exception scope", 400);
    integer(exception.at, "exception time");
    nonempty(exception.reason, "exception reason");
  }
  const changed = await tx.run(`INSERT INTO source
    (id,kind,adapter_key,adapter_version,url,language,attribution,terms_url,rank,enabled,period_ms,
      host_paths,categories,minimum_delay_ms,robots_policy,robots_exception,config_revision)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET adapter_key=excluded.adapter_key,
    adapter_version=excluded.adapter_version,url=excluded.url,language=excluded.language,attribution=excluded.attribution,
    terms_url=excluded.terms_url,rank=excluded.rank,period_ms=excluded.period_ms,host_paths=excluded.host_paths,
    categories=excluded.categories,minimum_delay_ms=excluded.minimum_delay_ms,robots_policy=excluded.robots_policy,
    robots_exception=excluded.robots_exception,enabled=excluded.enabled,config_revision=excluded.config_revision
    WHERE excluded.config_revision>source.config_revision`,
    [nonempty(input.id, "source ID"), input.kind, nonempty(input.adapterKey, "adapter key"),
      nonempty(input.adapterVersion, "adapter version"), https(input.url, "source URL"), input.language,
      nonempty(input.attribution, "attribution"), input.termsUrl ? https(input.termsUrl, "terms URL") : null,
      integer(input.rank ?? 0, "source rank"), active,
      integer(input.periodMs ?? 900000, "poll period", 900000), array(input.hostPaths ?? [], "source paths"),
      array(input.categories ?? [], "source categories"), integer(input.minimumDelayMs ?? 3000, "poll delay", 3000),
      exception ? "exception" : "respect", exception ? JSON.stringify(exception) : null, integer(input.revision, "source revision")]);
  await tx.run("INSERT INTO poll_state (source_id) VALUES (?) ON CONFLICT DO NOTHING", [input.id]);
  return changed === 1;
}

export async function seedJokeSource(tx: Session, input: SourceInput) {
  if (input.kind !== "joke" || input.enabled !== undefined || input.adapterVersion !== JOKE_ADAPTER_VERSION) {
    throw new DbError("Invalid default joke route");
  }
  const existing = await first(tx, "SELECT kind,adapter_key,adapter_version,config_revision FROM source WHERE id=?", [input.id]);
  if (!existing) return putSource(tx, input);
  if (existing.kind !== "joke" || existing.adapter_key !== input.adapterKey ||
      !isPreviousJokeAdapter(str(existing, "adapter_version"))) return false;
  const revision = integer(num(existing, "config_revision") + 1, "source revision");
  await expectChange(tx, "UPDATE source SET adapter_version=?,config_revision=? WHERE id=? AND config_revision=?",
    [input.adapterVersion, revision, input.id, num(existing, "config_revision")]);
  return true;
}

export function mapItem(row: Row): SourceItemState {
  return { id: str(row, "id"), clusterId: str(row, "cluster_id"), stage: str(row, "stage") as SourceItemState["stage"],
    revision: num(row, "revision"), inputDigest: str(row, "stage_digest") };
}

export async function itemRow(tx: Session, id: string) {
  return required(await first(tx, `SELECT i.*,s.enabled AS source_enabled,s.adapter_version AS current_adapter,s.config_revision AS source_revision,
    p.enabled AS publisher_enabled,p.domain AS publisher_domain FROM source_item i JOIN source s ON s.id=i.source_id
    JOIN publisher p ON p.id=i.publisher_id WHERE i.id=?`, [id]), "Unknown source item");
}

export function assertCurrentItem(row: Row, expected: Pick<SourceItemState, "id" | "stage" | "revision" | "inputDigest">) {
  const actual = mapItem(row);
  if (row.source_enabled !== 1 || row.publisher_enabled !== 1 || actual.stage === "blocked") throw new DbError("Discovery source or publisher is disabled");
  if (actual.id !== expected.id || actual.stage !== expected.stage || actual.revision !== expected.revision ||
      actual.inputDigest !== expected.inputDigest) throw new DbError("Stale item revision, stage, or input digest");
}

export async function upsertItem(tx: Session, sourceId: string, input: SourceItemInput): Promise<SourceItemState> {
  if (sourceId === uploadedLinkSource.id) throw new DbError("Uploaded links require a file batch");
  return storeItem(tx, sourceId, input);
}

async function storeItem(tx: Session, sourceId: string, input: SourceItemInput, retainDisabled = false): Promise<SourceItemState> {
  const source = await first(tx, "SELECT kind FROM source WHERE id=? AND enabled=1 AND kind IN ('news','link')", [sourceId]);
  if (!source || !await first(tx, "SELECT 1 FROM publisher WHERE id=? AND (enabled=1 OR ?=1)", [input.publisherId, Number(retainDisabled)])) {
    throw new DbError("Discovery source or publisher is disabled");
  }
  const canonical = https(input.canonicalUrl, "canonical URL");
  const external = input.externalId === undefined ? null : nonempty(input.externalId, "external ID", 2048);
  array(input.aliases ?? [], "item aliases", 50, 2048);
  const aliases = [...new Set([`url:${canonical}`, ...(external ? [`external:${external}`] : []),
    ...(input.aliases ?? []).map(alias => `alias:${alias}`)])];
  const matches = await tx.query(`SELECT item_id AS id FROM item_alias WHERE source_id=? AND alias IN (${placeholders(aliases.length)})
    UNION SELECT id FROM source_item WHERE source_id=? AND (canonical_url=? OR external_id=?)`,
    [sourceId, ...aliases, sourceId, canonical, external]);
  const discoveryPublishedAt = input.discoveryPublishedAt === undefined ? null
    : integer(input.discoveryPublishedAt, "discovery publication time");
  if (discoveryPublishedAt !== null &&
      (source.kind !== "link" || discoveryPublishedAt > input.observedAt || !external || !input.discoveryUrl)) {
    throw new DbError("Discovery publication time requires an observed link identity", 400);
  }
  if (matches.length > 1 && discoveryPublishedAt !== null) {
    const original = await first(tx, "SELECT * FROM source_item WHERE source_id=? AND canonical_url=?", [sourceId, canonical]);
    if (original) return mapItem(original);
  }
  if (matches.length > 1) throw new DbError("Conflicting discovery aliases");
  const existing = matches[0] ? await itemRow(tx, str(matches[0], "id")) : undefined;
  const observedAt = integer(input.observedAt, "observed time");
  checkDigest(input.contentDigest);
  const raw: Value[] = [input.discoveryUrl ? https(input.discoveryUrl, "discovery URL") : null, discoveryPublishedAt,
    input.score === undefined ? null : integer(input.score, "discovery score", -Number.MAX_SAFE_INTEGER),
    nonempty(input.headline, "discovery headline", 4096), input.description ?? null,
    input.leadUrl ? https(input.leadUrl, "lead URL") : null, input.language,
    input.publishedAt ?? null, observedAt, input.contentDigest, input.contentDigest];
  let id: string;
  if (existing) {
    id = str(existing, "id");
    // A link post that changes destinations does not gain a second article
    // identity. A reshare of an existing destination preserves the first post.
    if (discoveryPublishedAt !== null && existing.canonical_url !== canonical) return mapItem(existing);
    if (existing.publisher_id !== input.publisherId) throw new DbError("Discovery alias changed publisher");
    if (observedAt > num(existing, "observed_at") && existing.content_digest !== input.contentDigest &&
        (discoveryPublishedAt === null || existing.external_id === external) &&
        !["blocked","ready","rejected"].includes(str(existing, "stage")) && !await first(tx, "SELECT 1 FROM article WHERE item_id=?", [id])) {
      await tx.run(`UPDATE source_item SET discovery_url=?,discovery_published_at=?,score=?,headline=?,description=?,lead_url=?,language=?,
        published_at=?,observed_at=?,content_digest=?,stage_digest=?,stage='discovered',reason=NULL,next_eligible_at=NULL,
        revision=revision+1 WHERE id=?`, [...raw, id]);
    }
  } else {
    id = nonempty(input.id, "source item ID");
    const exact = input.cluster.digest ? checkDigest(input.cluster.digest, "cluster digest") : null;
    const clusters = await tx.query("SELECT id FROM story_cluster WHERE canonical_url=? OR content_digest=?", [canonical, exact]);
    if (clusters.length > 1) throw new DbError("Conflicting exact story clusters");
    const explicit = nonempty(input.cluster.id, "cluster ID");
    const explicitCluster = await first(tx, "SELECT id FROM story_cluster WHERE id=?", [explicit]);
    if (clusters[0] && explicitCluster && clusters[0].id !== explicitCluster.id) throw new DbError("Conflicting cluster selection");
    const clusterId = clusters[0] ? str(clusters[0], "id") : explicit;
    if (!clusters.length && !explicitCluster) {
      await tx.run(`INSERT INTO story_cluster (id,canonical_url,fingerprint,content_digest,headline_tokens,observed_at)
        VALUES (?,?,?,?,?,?)`, [clusterId, canonical, checkDigest(input.cluster.fingerprint), exact, input.cluster.headlineTokens, observedAt]);
    }
    await tx.run(`INSERT INTO source_item
      (id,source_id,publisher_id,canonical_url,external_id,discovery_url,discovery_published_at,score,headline,description,lead_url,
        language,published_at,observed_at,content_digest,stage_digest,cluster_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, sourceId, input.publisherId, canonical, external, ...raw, clusterId]);
  }
  for (const alias of aliases) {
    await tx.run("INSERT INTO item_alias VALUES (?,?,?) ON CONFLICT DO NOTHING", [sourceId, alias, id]);
  }
  return mapItem(await itemRow(tx, id));
}

function mapPoll(row: Row): PollState {
  return { watermark: num(row, "watermark"), nextDueAt: num(row, "next_due_at"), failures: num(row, "failures"),
    etag: optionalStr(row, "etag"), lastModified: optionalStr(row, "last_modified") };
}

async function redditPollPublisher(tx: Session, item: SourceItemInput) {
  const linked = linkPublisher(item.canonicalUrl);
  if (!linked || linked.canonical.href !== item.canonicalUrl || linked.route.publisher.id !== item.publisherId ||
      linked.route.publisher.language !== item.language || item.discoveryPublishedAt === undefined ||
      !item.discoveryUrl || !item.externalId || !redditPermalink(item.discoveryUrl, item.externalId)) return undefined;
  return admitLinkedPublisher(tx, linked.route);
}

async function admitLinkedPublisher(tx: Session, route: ArticleRoute) {
  const { publisher } = route;
  const lookup = "SELECT id,enabled FROM publisher WHERE domain=?";
  const existing = await first(tx, lookup, [publisher.domain]);
  if (existing) return existing;
  // The enabled link source admits new host identities. Seeded publisher
  // routes still require their explicit operator enablement.
  const discovered = "kind" in route;
  const withdrawn = discovered && await configurationWithdrawal(tx, "publisher", publisher.id, publisher.domain);
  await tx.run(`INSERT INTO publisher (id,domain,name,language,enabled,config_revision)
    VALUES (?,?,?,?,?,?) ON CONFLICT(domain) DO NOTHING`,
    [withdrawn ? str(withdrawn, "target_id") : publisher.id, publisher.domain, publisher.name, publisher.language,
      Number(discovered && !withdrawn), publisher.revision]);
  return first(tx, lookup, [publisher.domain]);
}

function validUploadedArticle(value: string) {
  const linked = linkPublisher(value);
  if (!linked?.supported || blockedArticlePath(linked.canonical)) return undefined;
  // Escaping characters and rewriting queries can make the canonical URL longer than the submitted string.
  try { httpsUrl(linked.canonical.href); }
  catch { return undefined; }
  return linked;
}

export async function importUploadedLinks(tx: Session, now: number, batchDigest: string, links: string[]) {
  checkDigest(batchDigest, "uploaded batch digest");
  if (links.length > uploadedLinkBatchLimit) throw new DbError("Uploaded link batch exceeds limit");
  const source = await getEnabledDiscoverySource(tx, uploadedLinkSource.id);
  if (!source || !isUploadedLinkSource(source)) throw new DbError("Uploaded publisher link source is disabled");
  const counts = { imported: 0, duplicates: 0, skipped: 0 };
  for (const value of links) {
    const linked = validUploadedArticle(value);
    if (!linked ||
        !permitted(linked.canonical, articleFetchScope(linked.route, scopeFor(source), linked.canonical))) {
      counts.skipped++;
      continue;
    }
    const canonical = linked.canonical.href;
    if (await first(tx, "SELECT 1 FROM source_item WHERE canonical_url=? LIMIT 1", [canonical])) {
      counts.duplicates++;
      continue;
    }
    const publisher = await admitLinkedPublisher(tx, linked.route);
    if (!publisher || publisher.enabled !== 1) {
      counts.skipped++;
      continue;
    }
    const id = digest([source.id, canonical]);
    const contentDigest = digest([source.adapterVersion, batchDigest, canonical]);
    const item = await storeItem(tx, source.id, {
      id, publisherId: str(publisher, "id"), canonicalUrl: canonical, externalId: "upload:" + batchDigest + ":" + id,
      headline: canonical, language: linked.route.publisher.language, observedAt: now, contentDigest,
      cluster: { id: digest(["cluster", canonical]), fingerprint: digest(canonical), headlineTokens: "" },
    });
    const prefiltered = await commitStage(tx, now, { itemId: item.id, expectedStage: item.stage,
      expectedRevision: item.revision, inputDigest: item.inputDigest, result: { kind: "prefilter", decision: "pass" } });
    // URL-only input has no summary. Store an unscored context hold in the existing review fields.
    await commitStage(tx, now, { itemId: prefiltered.id, expectedStage: prefiltered.stage,
      expectedRevision: prefiltered.revision, inputDigest: prefiltered.inputDigest,
      result: { kind: "summary", review: {
        id: "review-upload-" + item.id, rubricVersion: uploadedLinkContextVersion, promptVersion: uploadedLinkContextVersion,
        model: "local-upload-intake", schemaVersion: 1, attempt: 0, stress: 0, interest: 0, credibility: 0, novelty: 0,
        confidence: 0, flags: ["needs_context"], tags: [], reasons: [uploadedLinkNoSummary], rawDecision: "hold", decision: "hold",
      } },
    });
    counts.imported++;
  }
  return counts;
}

export async function pollState(tx: Session, sourceId: string) {
  const result = await first(tx, "SELECT * FROM poll_state WHERE source_id=?", [sourceId]);
  return result ? mapPoll(result) : null;
}

export async function commitPoll(tx: Session, now: number, input: PollCommitInput): Promise<PollState> {
  if (input.sourceId === uploadedLinkSource.id) throw new DbError("Uploaded links require a file batch");
  const row = required(await first(tx, `SELECT p.*,s.id,s.kind,s.adapter_key,s.adapter_version,s.url,s.language,s.config_revision
    FROM poll_state p JOIN source s ON s.id=p.source_id
    WHERE s.enabled=1 AND p.source_id=?`, [input.sourceId]), "Source is disabled or unknown");
  if (num(row, "watermark") !== input.expectedWatermark) throw new DbError("Stale poll watermark");
  if (input.expectedSourceRevision !== undefined && input.expectedSourceRevision !== num(row, "config_revision")) {
    throw new DbError("Stale poll source revision");
  }
  const due = integer(input.nextDueAt, "next poll time");
  const { result } = input;
  if (result.kind === "pacing-deferred") {
    integer(due, "paced poll time", now + 1);
    await tx.run("UPDATE poll_state SET next_due_at=?,last_error='origin-delay' WHERE source_id=?", [due, input.sourceId]);
  } else if (result.kind === "failure") {
    await tx.run(`UPDATE poll_state SET failures=failures+1,next_due_at=?,last_attempt_at=?,last_error=? WHERE source_id=?`,
      [due, now, nonempty(result.reason, "poll reason"), input.sourceId]);
  } else {
    if (result.kind === "items") {
      if (result.items.length > 1000) throw new DbError("Poll snapshot exceeds bound");
      const reddit = isRedditOAuthSource({ id: str(row, "id"), kind: str(row, "kind") as SourceKind,
        adapterKey: str(row, "adapter_key"), adapterVersion: str(row, "adapter_version"), url: str(row, "url"), language: str(row, "language") });
      const uploadSource = result.items.length && await getEnabledDiscoverySource(tx, uploadedLinkSource.id);
      const uploaded = new Set(uploadSource && isUploadedLinkSource(uploadSource) ? (
        await tx.query(`SELECT canonical_url FROM source_item WHERE source_id=? AND stage<>'blocked'
          AND canonical_url IN (${placeholders(result.items.length)})`,
        [uploadSource.id, ...result.items.map(item => item.canonicalUrl)])
      ).map(item => str(item, "canonical_url")) : []);
      for (const item of result.items) {
        const publisher = reddit ? await redditPollPublisher(tx, item)
          : await first(tx, "SELECT id,enabled FROM publisher WHERE id=?", [item.publisherId]);
        if (reddit && !publisher) throw new DbError("Invalid Reddit discovery provenance or publisher");
        if (reddit && publisher?.enabled === 0) {
          const current = await storeItem(tx, input.sourceId, { ...item, publisherId: str(publisher, "id") }, true);
          if (current.stage === "discovered" && current.inputDigest === item.contentDigest) {
            await tx.run("UPDATE source_item SET stage='held',reason='discovery-publisher-disabled',revision=revision+1 WHERE id=?", [current.id]);
          }
          continue;
        }
        if (publisher?.enabled === 0 || uploaded.has(item.canonicalUrl)) continue;
        const current = await upsertItem(tx, input.sourceId, publisher && publisher.id !== item.publisherId
          ? { ...item, publisherId: str(publisher, "id") } : item);
        if (current.stage === "discovered" && item.prefilter &&
            (item.discoveryPublishedAt === undefined || current.inputDigest === item.contentDigest)) {
          await commitStage(tx, now, { itemId: current.id, expectedStage: current.stage, expectedRevision: current.revision,
            inputDigest: current.inputDigest, result: { kind: "prefilter", ...item.prefilter } });
        }
      }
    }
    await tx.run(`UPDATE poll_state SET watermark=watermark+1,failures=0,next_due_at=?,last_attempt_at=?,last_success_at=?,
      last_error=NULL,etag=?,last_modified=? WHERE source_id=?`,
      [due, now, now, result.etag ?? (result.kind === "not-modified" ? optionalStr(row, "etag") : null),
        result.lastModified ?? (result.kind === "not-modified" ? optionalStr(row, "last_modified") : null), input.sourceId]);
  }
  return (await pollState(tx, input.sourceId))!;
}

function mediaUrl(value: string) {
  try {
    if (httpsUrl(value).href === value) return value;
  } catch {
    // Report a stable reason without echoing the input.
  }
  throw new DbError("Invalid extraction media URL", 400);
}

function extractionFigures(value: ExtractionMedia[]) {
  if (!Array.isArray(value) || value.length > 40) throw new DbError("Invalid extraction figures", 400);
  return value.map(item => {
    if (!item || typeof item.lead !== "boolean" || (!item.url && !item.caption)) {
      throw new DbError("Invalid extraction figure", 400);
    }
    if (item.creditUrls !== undefined && (!Array.isArray(item.creditUrls) || item.creditUrls.length > 10)) {
      throw new DbError("Invalid extraction figure credit URLs", 400);
    }
    return {
      url: item.url === undefined ? undefined : mediaUrl(item.url),
      caption: item.caption === undefined ? undefined : nonempty(item.caption, "figure caption", 8192),
      credit: item.credit === undefined ? undefined : nonempty(item.credit, "figure credit", 8192),
      creditUrl: item.creditUrl === undefined ? undefined : mediaUrl(item.creditUrl),
      creditUrls: item.creditUrls?.map(mediaUrl),
      alt: item.alt === undefined ? undefined : nonempty(item.alt, "figure alt text", 8192),
      lead: item.lead,
    };
  });
}

export function computeExtractionDigest(input: Omit<ExtractionInput, "extractedDigest">) {
  const fields = [input.language, input.headline, input.perex, input.paragraphs, input.captions, input.byline ?? null,
    input.publishedAt ?? null, input.sourceUrl, input.imageCreditUrl ?? null];
  return digest(input.figures === undefined ? fields : [...fields, extractionFigures(input.figures)]);
}

export async function recordReview(tx: Session, subjectId: string, stage: "summary" | "full" | "image" | "joke",
  targetDigest: string, review: ReviewInput) {
  const subjectColumn = stage === "joke" ? "joke_id" : "item_id";
  const screening = stage === "summary" || stage === "full";
  const prior = await tx.query(`SELECT id,attempt,decision FROM review WHERE ${subjectColumn}=? AND stage=? AND digest=?
      ${screening ? "AND rubric_version=?" : ""} ORDER BY attempt`,
    screening ? [subjectId, stage, targetDigest, review.rubricVersion] : [subjectId, stage, targetDigest]);
  if (prior.length && !(prior.length === 1 && prior[0].attempt === 0 && prior[0].decision === "hold" && review.attempt === 1) ||
      !prior.length && review.attempt !== 0) throw new DbError("Review attempt already consumed or escalation unauthorized");
  if (review.usageId && (review.decision === "pass" || (stage === "summary" && needsFullArticle(review))) &&
      !await first(tx, "SELECT 1 FROM llm_usage WHERE request_id=? AND status='confirmed'", [review.usageId])) {
    throw new DbError("Qualifying billable review requires a confirmed usage receipt");
  }
  return tx.run(`INSERT INTO review (id,item_id,joke_id,stage,digest,rubric_version,prompt_version,model,attempt,
    schema_version,stress,interest,credibility,novelty,confidence,flags,tags,reasons,image_decision,raw_decision,decision,usage_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [nonempty(review.id, "review ID"), stage === "joke" ? null : subjectId, stage === "joke" ? subjectId : null,
      stage, checkDigest(targetDigest), nonempty(review.rubricVersion, "rubric version"), nonempty(review.promptVersion, "prompt version"),
      nonempty(review.model, "model"), review.attempt, integer(review.schemaVersion, "review schema version", 1),
      review.stress, review.interest, review.credibility, review.novelty, review.confidence,
      array(review.flags, "flags"), array(review.tags, "tags"), array(review.reasons, "reasons"),
      review.imageDecision ?? null, review.rawDecision, review.decision, review.usageId ?? null]);
}

export async function commitStage(tx: Session, now: number, input: StageCommitInput): Promise<SourceItemState> {
  const row = await itemRow(tx, input.itemId);
  assertCurrentItem(row, { id: input.itemId, stage: input.expectedStage, revision: input.expectedRevision, inputDigest: input.inputDigest });
  const { result } = input;
  let stage: SourceItemState["stage"];
  let stageDigest = input.inputDigest;
  let reason: string | null = null;
  let fetchedAt = row.fetched_at ?? null;
  let nextEligibleAt: number | null = null;
  switch (result.kind) {
    case "prefilter": {
      if (input.expectedStage !== "discovered") throw new DbError("Prefilter requires a discovery");
      stage = result.decision === "pass" ? "prefiltered" : result.decision === "reject" ? "rejected" : "held";
      reason = result.decision === "pass" ? null : nonempty(result.reason ?? "prefilter", "prefilter reason");
      break;
    }
    case "summary":
    case "full": {
      if (input.expectedStage !== (result.kind === "summary" ? "prefiltered" : "extracted")) {
        throw new DbError("Review stage prerequisites missing");
      }
      await recordReview(tx, input.itemId, result.kind, stageDigest, result.review);
      stage = result.review.decision === "pass" ? (result.kind === "summary" ? "summary-passed" : "full-passed")
        : result.review.decision === "reject" ? "rejected" : result.review.attempt === 1 ? "held" : input.expectedStage;
      reason = result.review.decision === "pass" ? null : `${result.kind}-${result.review.decision}`;
      if (result.kind === "summary" && needsFullArticle(result.review, str(row, "source_id"))) {
        stage = "summary-passed";
        reason = "summary-needs-full-text";
      }
      break;
    }
    case "extraction": {
      if (input.expectedStage !== "summary-passed") throw new DbError("Extraction requires summary clearance");
      const e = result.extraction;
      const differentLanguage = e.outcome === "clean" && e.language.toLowerCase() !== str(row, "language").toLowerCase();
      const discovered = requiresRedditBinding(row);
      const reddit = discovered
        ? await getEnabledDiscoverySource(tx, redditOAuthSource.id) : null;
      const uploaded = row.source_id === uploadedLinkSource.id;
      const uploadSource = uploaded ? await getEnabledDiscoverySource(tx, uploadedLinkSource.id) : null;
      const uploadRoute = uploadSource && boundUploadedLinkRoute(uploadSource, row);
      if (e.adapterVersion !== row.current_adapter ||
          (discovered && (!reddit || !boundRedditRoute(reddit, row) || e.sourceUrl !== row.canonical_url ||
            row.language !== "und" || e.language.toLowerCase() === "und")) ||
          (uploaded && (!uploadRoute || e.sourceUrl !== row.canonical_url || uploadRoute.publisher.language !== row.language ||
            e.language.toLowerCase() === "und")) ||
          (differentLanguage && !discovered && !(uploadRoute && "kind" in uploadRoute)) ||
          computeExtractionDigest(e) !== e.extractedDigest) throw new DbError("Extraction inputs or output digest do not match");
      const fetched = await first(tx, `SELECT 1 FROM article_fetch WHERE id=? AND item_id=? AND input_digest=?
        AND item_revision=? AND adapter_version=? AND status='received' AND body_digest=?`,
        [e.fetchAttemptId, input.itemId, input.inputDigest, input.expectedRevision, e.adapterVersion, checkDigest(e.bodyDigest)]);
      if (!fetched) throw new DbError("Extraction has no matching fetch receipt");
      if (e.outcome === "clean") completeText(e);
      await tx.run(`INSERT INTO extraction (id,item_id,fetch_attempt_id,body_digest,adapter_version,language,headline,perex,
        paragraphs,captions,byline,published_at,source_url,image_credit_url,digest,outcome,figures) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [e.id, input.itemId, e.fetchAttemptId, e.bodyDigest, e.adapterVersion, e.language, e.headline, e.perex,
          array(e.paragraphs, "paragraphs", 1000, 20000), array(e.captions, "captions", 250, 8192),
          e.byline ?? null, e.publishedAt ?? null, https(e.sourceUrl, "extraction source URL"),
          e.imageCreditUrl ? https(e.imageCreditUrl, "image credit URL") : null, e.extractedDigest, e.outcome, e.figures === undefined ? null : JSON.stringify(extractionFigures(e.figures))]);
      stage = e.outcome === "clean" ? "extracted" : "held";
      stageDigest = e.extractedDigest;
      fetchedAt = now;
      reason = e.outcome === "clean" ? null : e.outcome;
      break;
    }
    case "defer-extraction":
      if (input.expectedStage !== "summary-passed" || await getArticleFetchAttempt(tx, input.itemId)) {
        throw new DbError("Only an unconsumed accepted extraction can be deferred");
      }
      stage = input.expectedStage;
      reason = "origin-delay";
      nextEligibleAt = integer(result.nextEligibleAt, "paced extraction time", now + 1);
      break;
    case "hold":
    case "reject":
      if (["ready", "blocked", "rejected"].includes(input.expectedStage)) throw new DbError("Item stage is terminal");
      stage = result.kind === "hold" ? "held" : "rejected";
      reason = nonempty(result.reason, "stage reason");
      nextEligibleAt = result.nextEligibleAt === undefined ? null : integer(result.nextEligibleAt, "retry time");
      break;
    default:
      throw new DbError("Unknown stage result", 400);
  }
  await expectChange(tx, `UPDATE source_item SET stage=?,stage_digest=?,reason=?,fetched_at=?,next_eligible_at=?,
    revision=revision+1 WHERE id=? AND revision=? AND stage_digest=?`,
    [stage, stageDigest, reason, fetchedAt, nextEligibleAt, input.itemId, input.expectedRevision, input.inputDigest]);
  return mapItem(await itemRow(tx, input.itemId));
}


function mapSource<Kind extends SourceKind = "news" | "link">(row: Row) {
  return {
    id: str(row, "id"), kind: str(row, "kind") as Kind, enabled: row.enabled === 1,
    adapterKey: str(row, "adapter_key"), adapterVersion: str(row, "adapter_version"), url: str(row, "url"),
    language: str(row, "language"), attribution: str(row, "attribution"), termsUrl: optionalStr(row, "terms_url"),
    revision: num(row, "config_revision"), periodMs: num(row, "period_ms"), rank: num(row, "rank"),
    hostPaths: parse<string[]>(row, "host_paths"), categories: parse<string[]>(row, "categories"),
    minimumDelayMs: num(row, "minimum_delay_ms"),
    robotsException: row.robots_exception ? parse<NonNullable<SourceInput["robotsException"]>>(row, "robots_exception") : null,
  };
}

export async function isEnabledPublisher(tx: Session, publisherId: string) {
  return Boolean(await first(tx, "SELECT 1 FROM publisher WHERE id=? AND enabled=1", [nonempty(publisherId, "publisher ID")]));
}

export async function getEnabledDiscoverySource(tx: Session, sourceId: string) {
  const row = await first(tx, "SELECT * FROM source WHERE id=? AND enabled=1 AND kind IN ('news','link')", [sourceId]);
  return row ? mapSource(row) : null;
}

export async function getJokeSource(tx: Session, sourceId: string, enabledOnly: boolean) {
  const row = await first(tx, "SELECT * FROM source WHERE id=? AND kind='joke' AND (enabled=1 OR ?=0)", [sourceId, Number(enabledOnly)]);
  return row ? mapSource<"joke">(row) : null;
}

export async function getEnabledMediaSource(tx: Session, sourceId: string) {
  const row = await first(tx, "SELECT * FROM source WHERE id=? AND enabled=1 AND kind='image'", [sourceId]);
  return row ? mapSource<"image">(row) : null;
}

export async function getImageSubject(tx: Session, item: SourceItemState) {
  const row = await itemRow(tx, item.id);
  assertCurrentItem(row, item);
  return { sourceId: str(row, "source_id"), publisherId: str(row, "publisher_id"),
    canonicalUrl: str(row, "canonical_url"), publisherDomain: str(row, "publisher_domain") };
}

function requiresRedditBinding(row: Row) {
  if (row.source_id !== redditOAuthSource.id) return false;
  const route = linkPublisher(str(row, "canonical_url"))?.route;
  return !route || "kind" in route;
}

function boundRedditRoute(source: Parameters<typeof isRedditOAuthSource>[0], row: Row) {
  const url = optionalStr(row, "discovery_url");
  const externalId = optionalStr(row, "external_id");
  if (!isRedditOAuthSource(source) || !url || !externalId || optionalNum(row, "discovery_published_at") === null ||
      !redditPermalink(url, externalId)) return undefined;
  return articleRouteFor(source, str(row, "publisher_id"), str(row, "canonical_url"), str(row, "publisher_domain"));
}

function boundUploadedLinkRoute(source: Parameters<typeof isUploadedLinkSource>[0], row: Row) {
  const canonical = str(row, "canonical_url");
  const external = /^upload:([a-f0-9]{64}):([a-f0-9]{64})$/.exec(optionalStr(row, "external_id") ?? "");
  if (!isUploadedLinkSource(source) || !external || external[2] !== row.id ||
      digest([source.adapterVersion, external[1], canonical]) !== row.content_digest) return undefined;
  return articleRouteFor(source, str(row, "publisher_id"), canonical, str(row, "publisher_domain"));
}

export async function listDueSources(tx: Session, now: number, limit: number) {
  const rows = await tx.query(`SELECT s.*,p.etag,p.last_modified,p.watermark,p.failures,p.next_due_at,p.last_error
    FROM source s JOIN poll_state p ON p.source_id=s.id
    WHERE s.enabled=1 AND s.kind IN ('news','link') AND s.id<>? AND p.next_due_at<=?
    ORDER BY p.next_due_at,s.rank,s.id LIMIT ?`,
    [uploadedLinkSource.id, integer(now, "due time"), integer(limit, "source limit", 1, 500)]);
  return rows.map(row => ({ ...mapSource(row), poll: mapPoll(row),
    ...(row.last_error === "origin-delay" ? { pacingDeferred: true } : {}),
  }));
}

function validateOrigin(origin: string) {
  if (mediaUrl(origin + "/") !== origin + "/" || new URL(origin).origin !== origin) throw new DbError("Invalid ingestion origin", 400);
  return origin;
}

export async function ingestionOrigin(tx: Session, origin: string): Promise<IngestionOrigin> {
  const row = await first(tx, "SELECT last_started_at,retry_at,failures FROM ingestion_origin WHERE origin=?", [validateOrigin(origin)]);
  return row ? { lastStartedAt: optionalNum(row, "last_started_at"), retryAt: num(row, "retry_at"), failures: num(row, "failures") }
    : { lastStartedAt: null, retryAt: 0, failures: 0 };
}

export async function ingestionRobots(tx: Session, origin: string, at?: number) {
  const after = at === undefined ? -1 : integer(at, "robots lookup time");
  const row = await first(tx, "SELECT robots_text,robots_expires_at FROM ingestion_origin WHERE origin=? AND robots_expires_at>?",
    [validateOrigin(origin), after]);
  return row ? { text: str(row, "robots_text"), expiry: num(row, "robots_expires_at") } : null;
}

export async function cacheIngestionRobots(tx: Session, now: number, origin: string, text: string) {
  if (typeof text !== "string" || Buffer.byteLength(text, "utf8") > 512_000) throw new DbError("Invalid robots body", 400);
  await expectChange(tx, "UPDATE ingestion_origin SET robots_text=?,robots_expires_at=? WHERE origin=?",
    [text, now + 86_400_000, validateOrigin(origin)]);
}

// One admission covers the bounded robots and redirect chain of a single top-up.
export const JOKE_FETCH_ADMISSION_MS = 300_000;

export async function acquireJokeFetch(tx: Session, now: number, origin: string, requestId: string) {
  validateOrigin(origin);
  nonempty(requestId, "joke fetch request ID");
  const active = await tx.query("SELECT origin,expires_at FROM joke_fetch_admission WHERE expires_at>? ORDER BY expires_at", [now]);
  const existing = active.find(row => row.origin === origin);
  if (existing) return { reason: "origin-busy", retryAt: num(existing, "expires_at") };
  if (active.length >= 2) return { reason: "gateway-busy", retryAt: num(active[0], "expires_at") };
  await tx.run("DELETE FROM joke_fetch_admission WHERE expires_at<=?", [now]);
  await tx.run("INSERT INTO joke_fetch_admission VALUES (?,?,?)",
    [origin, requestId, integer(now + JOKE_FETCH_ADMISSION_MS, "joke fetch expiry")]);
  return null;
}

export async function releaseJokeFetch(tx: Session, origin: string, requestId: string) {
  await tx.run("DELETE FROM joke_fetch_admission WHERE origin=? AND request_id=?", [validateOrigin(origin), requestId]);
}

export async function beginIngestionRequest(tx: Session, now: number, origin: string, delayMs: number,
  authority?: { sourceId: string; revision: number; publisherId?: string; item?: SourceItemState; indexedMedia?: true; jokeAdmissionId?: string }) {
  if (authority) {
    const source = authority.jokeAdmissionId ? await getJokeSource(tx, authority.sourceId, true) :
      await (authority.indexedMedia ? getEnabledMediaSource : getEnabledDiscoverySource)(tx, authority.sourceId);
    if (!source || source.revision !== authority.revision) throw new DbError("Stale request source policy");
    if (authority.jokeAdmissionId && !await first(tx, `SELECT 1 FROM joke_fetch_admission
      WHERE origin=? AND request_id=? AND expires_at>=?`, [origin, authority.jokeAdmissionId, now + 12_000])) {
      throw new DbError("Joke fetch admission expired or replaced");
    }
    if (authority.publisherId && !await isEnabledPublisher(tx, authority.publisherId)) throw new DbError("Request publisher is disabled");
    if (authority.item) {
      const row = await itemRow(tx, authority.item.id);
      assertCurrentItem(row, authority.item);
      if (!authority.indexedMedia && row.source_id !== authority.sourceId) throw new DbError("Article request source mismatch");
      if (!authority.indexedMedia && requiresRedditBinding(row) &&
          (!boundRedditRoute(source, row) || new URL(str(row, "canonical_url")).origin !== origin ||
            row.publisher_id !== authority.publisherId)) throw new DbError("Reddit request publisher origin mismatch");
      if (!authority.indexedMedia && row.source_id === uploadedLinkSource.id) {
        const route = boundUploadedLinkRoute(source, row);
        if (!route || row.publisher_id !== authority.publisherId ||
            ("kind" in route && new URL(str(row, "canonical_url")).origin !== origin)) {
          throw new DbError("Uploaded link request publisher origin mismatch");
        }
      }
    }
  }
  const delay = integer(delayMs, "origin delay", 3000);
  const previous = await ingestionOrigin(tx, origin);
  const eligible = Math.max(previous.retryAt, previous.lastStartedAt === null ? 0
    : Math.min(Number.MAX_SAFE_INTEGER, previous.lastStartedAt + delay));
  if (eligible > now) return eligible;
  await tx.run(`INSERT INTO ingestion_origin (origin,last_started_at) VALUES (?,?)
    ON CONFLICT(origin) DO UPDATE SET last_started_at=excluded.last_started_at`, [origin, now]);
  return null;
}

export async function finishIngestionRequest(tx: Session, now: number, origin: string, retryAt?: number) {
  const preserve = retryAt === undefined ? 0 : integer(retryAt, "origin retry time", now);
  await expectChange(tx, `UPDATE ingestion_origin SET retry_at=max(retry_at,?),
    failures=CASE WHEN ?<>0 THEN failures+1 ELSE 0 END WHERE origin=?`, [preserve, preserve, validateOrigin(origin)]);
}

export async function findRecentClusters(tx: Session, now: number, limit: number) {
  const rows = await tx.query(`SELECT c.id,c.canonical_url,c.fingerprint,c.headline_tokens,c.observed_at,c.selected_item_id,c.winner_revision,
    i.description,i.published_at,i.language FROM story_cluster c
    LEFT JOIN source_item i ON i.id=COALESCE(c.selected_item_id,(SELECT m.id FROM source_item m
      WHERE m.cluster_id=c.id ORDER BY m.id LIMIT 1))
    WHERE c.observed_at BETWEEN ? AND ? ORDER BY c.observed_at DESC,c.id LIMIT ?`,
    [Math.max(0, integer(now, "lookup time") - 14 * 86_400_000), now, integer(limit, "cluster limit", 1, 1000)]);
  return rows.map(row => ({
    id: str(row, "id"), canonicalUrl: str(row, "canonical_url"), fingerprint: str(row, "fingerprint"),
    headlineTokens: str(row, "headline_tokens"), observedAt: num(row, "observed_at"),
    selectedItemId: optionalStr(row, "selected_item_id"), winnerRevision: num(row, "winner_revision"),
    description: optionalStr(row, "description"), publishedAt: optionalNum(row, "published_at"), language: optionalStr(row, "language"),
  }));
}

function preferredExtractionId(cluster: "?" | "queued.cluster_id") {
  return `SELECT i.id FROM source_item i JOIN source s ON s.id=i.source_id
    JOIN publisher p ON p.id=i.publisher_id WHERE i.cluster_id=${cluster} AND s.enabled=1 AND p.enabled=1
    AND i.stage IN ('summary-passed','extracted','full-passed','ready')
    ORDER BY CASE i.stage WHEN 'ready' THEN 0 WHEN 'full-passed' THEN 1 WHEN 'extracted' THEN 2 ELSE 3 END,
      s.rank,(i.lead_url IS NULL),i.observed_at,i.id LIMIT 1`;
}

export async function preferredExtraction(tx: Session, clusterId: string) {
  const row = await first(tx, `SELECT id,stage FROM source_item WHERE id=(${preferredExtractionId("?")})`,
    [nonempty(clusterId, "cluster ID")]);
  return row ? { id: str(row, "id"), stage: str(row, "stage") as ItemStage } : null;
}

export async function listStageItems(tx: Session, stage: ItemStage, now: number, limit: number, extraction?: "early" | "late") {
  const preference = extraction ? `JOIN source_item preferred ON preferred.id=(${preferredExtractionId("queued.cluster_id")})` : "";
  const eligibility = extraction === "early" ? "AND preferred.id=queued.id AND queued.reason='origin-delay'"
    : extraction === "late" ? "AND (preferred.id=queued.id OR preferred.stage='ready')" : "";
  const rows = await tx.query(`SELECT queued.*,p.domain AS publisher_domain FROM source_item queued JOIN source s ON s.id=queued.source_id
    JOIN publisher p ON p.id=queued.publisher_id ${preference}
    WHERE queued.stage=? AND s.enabled=1 AND p.enabled=1
    AND (queued.next_eligible_at IS NULL OR queued.next_eligible_at<=?) ${eligibility}
    ORDER BY queued.observed_at,queued.id LIMIT ?`, [stage, integer(now, "queue time"), integer(limit, "queue limit", 1, 500)]);
  return rows.map(row => ({
    ...mapItem(row), sourceId: str(row, "source_id"), publisherId: str(row, "publisher_id"), canonicalUrl: str(row, "canonical_url"),
    publisherDomain: str(row, "publisher_domain"),
    language: str(row, "language"), headline: str(row, "headline"), description: optionalStr(row, "description"),
    leadUrl: optionalStr(row, "lead_url"), publishedAt: optionalNum(row, "published_at"), reason: optionalStr(row, "reason"),
    externalId: optionalStr(row, "external_id"), discoveryUrl: optionalStr(row, "discovery_url"),
    discoveryPublishedAt: optionalNum(row, "discovery_published_at"), score: optionalNum(row, "score"),
  }));
}

export async function getCurrentExtraction(tx: Session, itemId: string, extractionDigest: string) {
  const row = await first(tx, `SELECT e.* FROM extraction e JOIN source_item i ON i.id=e.item_id
    JOIN source s ON s.id=i.source_id JOIN publisher p ON p.id=i.publisher_id
    WHERE e.item_id=? AND e.digest=? AND i.stage_digest=e.digest AND e.adapter_version=s.adapter_version
    AND s.enabled=1 AND p.enabled=1 AND e.outcome='clean' ORDER BY e.id LIMIT 1`, [itemId, checkDigest(extractionDigest)]);
  if (!row) return null;
  return {
    id: str(row, "id"), fetchAttemptId: str(row, "fetch_attempt_id"), adapterVersion: str(row, "adapter_version"),
    bodyDigest: str(row, "body_digest"), extractedDigest: str(row, "digest"), outcome: "clean" as const,
    language: str(row, "language"), headline: str(row, "headline"), perex: str(row, "perex"),
    paragraphs: parse<string[]>(row, "paragraphs"), captions: parse<string[]>(row, "captions"),
    sourceUrl: str(row, "source_url"), byline: optionalStr(row, "byline"),
    imageCreditUrl: optionalStr(row, "image_credit_url"), publishedAt: optionalNum(row, "published_at"),
    ...(row.figures === null ? {} : { figures: parse<ExtractionMedia[]>(row, "figures") }),
  };
}

export async function getArticleFetchAttempt(tx: Session, itemId: string) {
  const row = await first(tx, "SELECT id,status FROM article_fetch WHERE item_id=?", [nonempty(itemId, "item ID")]);
  return row ? { id: str(row, "id"), status: str(row, "status") } : null;
}

export async function reserveArticleFetch(tx: Session, now: number, item: SourceItemState, sourceRevision?: number) {
  const row = await itemRow(tx, item.id);
  assertCurrentItem(row, item);
  if (item.stage !== "summary-passed") throw new DbError("Article fetch requires summary clearance");
  if (sourceRevision !== undefined && sourceRevision !== num(row, "source_revision")) throw new DbError("Stale fetch source revision");
  const prior = await getArticleFetchAttempt(tx, item.id);
  if (prior) return { ...prior, created: false, url: str(row, "canonical_url") };
  const id = randomUUID();
  await tx.run(`INSERT INTO article_fetch (id,item_id,input_digest,item_revision,adapter_version,status,started_at)
    VALUES (?,?,?,?,?,'reserved',?)`, [id, item.id, item.inputDigest, item.revision, str(row, "current_adapter"), now]);
  return { id, status: "reserved", created: true, url: str(row, "canonical_url") };
}

export async function finishArticleFetch(tx: Session, now: number, id: string, receipt: ArticleFetchReceipt) {
  if (!["received","failed","unknown"].includes(receipt.kind)) throw new DbError("Invalid fetch receipt", 400);
  const fetch = required(await first(tx, "SELECT * FROM article_fetch WHERE id=?", [id]), "Unknown fetch attempt");
  const bodyDigest = receipt.kind === "received" ? checkDigest(receipt.bodyDigest) : null;
  const reason = receipt.kind === "received" ? null : nonempty(receipt.reason, "fetch reason");
  const receiptDigest = digest([receipt.kind, bodyDigest, reason]);
  if (fetch.status !== "reserved") {
    if (fetch.receipt_digest !== receiptDigest) throw new DbError("Conflicting fetch receipt");
    return { id, status: receipt.kind };
  }
  const itemId = str(fetch, "item_id");
  const item = await itemRow(tx, itemId);
  assertCurrentItem(item, { id: itemId, stage: "summary-passed", revision: num(fetch, "item_revision"),
    inputDigest: str(fetch, "input_digest") });
  if (item.current_adapter !== fetch.adapter_version) throw new DbError("Stale fetch adapter version");
  await tx.run("UPDATE article_fetch SET status=?,finished_at=?,body_digest=?,receipt_digest=?,reason=? WHERE id=?",
    [receipt.kind, now, bodyDigest, receiptDigest, reason, id]);
  if (receipt.kind !== "received") {
    await expectChange(tx, "UPDATE source_item SET stage='held',reason=?,revision=revision+1 WHERE id=? AND revision=?",
      [reason, itemId, num(fetch, "item_revision")]);
  }
  return { id, status: receipt.kind };
}
