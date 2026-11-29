import { httpsUrl } from "../ingestion/network-policy";
import { adapters, extractJokePage, isJokeAdapter, isManagedJokeUrl, jokeSourceId, JOKE_ADAPTER_VERSION, requiresJokeExtraction,
  type JokePage } from "../jokes/adapters";
import { validateJokeFit } from "../joke-fit";
import { areNearJokes, FIT_RULES_VERSION, identifyJoke, sha256 } from "../jokes/identity";
import { compileRotation, createChangedRotation, createRotation, JOKE_BUCKET_MS, JOKE_ROTATION_VERSION, sequenceIndex } from "../jokes/rotation";
import type { Session } from "./connection";
import { recordReview } from "./discovery";
import { array, checkDigest, DbError, emitChange, expectChange, first, https, integer, nonempty, num, optionalStr, required, str } from "./store";
import type { BuildJokePoolInput, JokeInput, JokePoolInput, ObservedJokeInput, ReviewInput } from "./types";

export async function ingestJoke(tx: Session, input: ObservedJokeInput, cached = false, explicitFitFailure = false) {
  const source = await first(tx, "SELECT id,enabled,config_revision,adapter_key,adapter_version,url FROM source WHERE id=? AND kind='joke'", [input.sourceId]);
  const allowed = cached
    ? !await first(tx, "SELECT 1 FROM admin_action WHERE target_kind='source' AND target_id=? LIMIT 1", [input.sourceId])
    : source?.enabled === 1;
  if (!source || !allowed || input.expectedSourceRevision !== undefined && source.config_revision !== input.expectedSourceRevision) {
    throw new DbError("Joke source is disabled or stale");
  }
  const raw = nonempty(input.text, "joke text", 4096);
  const key = nonempty(input.itemKey, "joke item key", 1024);
  const alikAnchor = /^https:\/\/www\.alik\.cz\/v\/kratke(?:\/\d+)?\/?#cislo-\d+$/.test(input.attributionUrl);
  const attributionUrl = alikAnchor ? input.attributionUrl : https(input.attributionUrl, "joke attribution");
  const provenance = nonempty(input.provenance, "joke provenance", 4096);
  const provenanceDigest = sha256(provenance);
  const identity = identifyJoke(raw);
  const { digest, canonicalDigest, signature } = identity;
  const fit = explicitFitFailure && identity.fit.fits ? { fits: false, reason: "legacy-fit-fail" } : identity.fit;
  const seen = await first(tx, "SELECT joke_id,disposition,fit_reason FROM joke_observation WHERE source_id=? AND item_key=? AND digest=? AND provenance_digest=?",
    [input.sourceId, key, digest, provenanceDigest]);
  if (seen) return { id: str(seen, "joke_id"), created: false, disposition: str(seen, "disposition"), fitReason: str(seen, "fit_reason") };
  // A malformed representation must not reserve the canonical identity ahead of a fitting one.
  const rejectedKey = sha256(JSON.stringify(["fit-failed", canonicalDigest]));
  let match = await first(tx, "SELECT id FROM joke WHERE digest=?", [digest]);
  let disposition = match ? "exact-duplicate" : null;
  if (!match) {
    match = await first(tx, "SELECT id FROM joke WHERE canonical_digest=? AND fit='pass'", [canonicalDigest]);
    if (!fit.fits && !match) match = await first(tx, "SELECT id FROM joke WHERE canonical_digest=?", [rejectedKey]);
    if (match) disposition = "canonical-duplicate";
  }
  if (!match && fit.fits) {
    const rows = await tx.query("SELECT id,text FROM joke WHERE fit='pass' ORDER BY id");
    for (const row of rows) {
      const existing = identifyJoke(str(row, "text"));
      if (existing.fit.fits && (existing.canonicalDigest === canonicalDigest || areNearJokes(existing.signature, signature))) {
        match = row;
        disposition = existing.canonicalDigest === canonicalDigest ? "canonical-duplicate" : "near-duplicate";
        break;
      }
    }
  }
  const id = match ? str(match, "id") : nonempty(input.id, "joke ID");
  if (!match) {
    await tx.run(`INSERT INTO joke (id,source_id,item_key,attribution_url,label,text,digest,canonical_digest,similarity_signature,
      provenance,fit_rules_version,fit,state,reason,requires_current_extraction) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, input.sourceId, sha256(JSON.stringify([key, digest])), attributionUrl, nonempty(input.label, "joke label"), raw,
        digest, fit.fits ? canonicalDigest : rejectedKey, JSON.stringify(fit.fits ? signature : []),
        provenance, FIT_RULES_VERSION, fit.fits ? "pass" : "fail", fit.fits ? "candidate" : "rejected", fit.fits ? null : fit.reason,
        Number(requiresJokeExtraction({ id: str(source, "id"), key: str(source, "adapter_key"),
          version: str(source, "adapter_version"), url: str(source, "url") }) || isManagedJokeUrl(attributionUrl))]);
  }
  disposition ??= fit.fits ? "candidate" : "rejected";
  await tx.run("INSERT INTO joke_discovery VALUES (?,?,?,?) ON CONFLICT DO NOTHING", [input.sourceId, key, id, match ? disposition : null]);
  await tx.run("INSERT INTO joke_observation VALUES (?,?,?,?,?,?,?,?,?,?)",
    [input.sourceId, key, digest, provenanceDigest, id, attributionUrl, raw, provenance, fit.reason, disposition]);
  return { id, created: !match, disposition, fitReason: fit.reason };
}

export async function ingestCapturedJokePage(tx: Session, page: JokePage, mode: "cached" | "live", expectedRevision?: number) {
  const { adapter, body } = page;
  if (!isJokeAdapter(adapter)) throw new DbError("Unknown joke adapter");
  const sourceId = jokeSourceId(adapter);
  const route = await first(tx, "SELECT * FROM source WHERE id=? AND kind='joke'", [sourceId]);
  if (!route || route.adapter_key !== adapter || route.adapter_version !== JOKE_ADAPTER_VERSION ||
      (mode === "live" && (route.enabled !== 1 || route.config_revision !== expectedRevision))) {
    throw new DbError("Joke route is unavailable or stale");
  }
  if (mode === "cached" && await first(tx, "SELECT 1 FROM admin_action WHERE target_kind='source' AND target_id=? LIMIT 1", [sourceId])) {
    throw new DbError("Joke source is disabled");
  }
  const url = httpsUrl(page.url);
  const listing = page.listingUrl ? httpsUrl(page.listingUrl) : null;
  if (listing && (listing.origin !== url.origin || adapter !== "csvd" ||
      !/^\/kategorie\/(?:deti|skola)(?:\/page\/[1-9]\d*)?\/$/.test(listing.pathname) || listing.search)) {
    throw new DbError("Invalid joke listing provenance");
  }
  const cards = extractJokePage(adapter, url.href, body);
  integer(cards.length, "joke page size", 0, 500);
  const captureDigest = sha256(body);
  const label = adapters[adapter].label;
  const results = [];
  for (const card of cards) {
    const digest = sha256(card.text);
    const provenance = JSON.stringify({ adapter: JOKE_ADAPTER_VERSION, mode, pageUrl: url.href, listingUrl: listing?.href ?? null,
      externalId: card.externalId, ordinal: card.ordinal, captureDigest });
    const result = await ingestJoke(tx, {
      id: "joke-" + digest, sourceId, itemKey: card.externalId ?? `${url.href}#item-${card.ordinal}`,
      label, attributionUrl: card.attributionUrl, text: card.text, provenance,
      expectedSourceRevision: num(route, "config_revision"),
    }, mode === "cached");
    if (result.fitReason === "fits") {
      // A duplicate certifies only the exact retained bytes and attribution from this source.
      await tx.run(`INSERT INTO joke_extraction_proof (joke_id,adapter_version,digest,capture_digest)
        SELECT id,?,digest,? FROM joke WHERE id=? AND source_id=? AND attribution_url=? AND label=? AND digest=? AND text=? AND fit='pass'
        ON CONFLICT(joke_id) DO UPDATE SET adapter_version=excluded.adapter_version,digest=excluded.digest,capture_digest=excluded.capture_digest
        WHERE joke_extraction_proof.adapter_version<>excluded.adapter_version`,
      [JOKE_ADAPTER_VERSION, captureDigest, result.id, sourceId, card.attributionUrl, label, digest, card.text]);
    }
    results.push(result);
  }
  return results;
}

const proofExists = `EXISTS (SELECT 1 FROM joke_extraction_proof proof WHERE proof.joke_id=j.id
  AND proof.digest=j.digest AND proof.adapter_version=?)`;

export async function quarantineOldJokeExtractions(tx: Session) {
  const sources = await tx.query("SELECT id,adapter_key,adapter_version,url FROM source WHERE kind='joke'");
  for (const source of sources) {
    const id = str(source, "id");
    if (requiresJokeExtraction({ id, key: str(source, "adapter_key"), version: str(source, "adapter_version"), url: str(source, "url") })) {
      await tx.run("UPDATE joke SET requires_current_extraction=1 WHERE source_id=?", [id]);
    }
  }
  // Keep a legacy capture quarantined even if its route was subsequently reconfigured.
  await tx.run(`UPDATE joke SET requires_current_extraction=1 WHERE CASE WHEN json_valid(provenance)
    THEN json_extract(provenance,'$.adapter') IN ('joke-html-v1','joke-html-v2') ELSE 0 END`);
  const retained = await tx.query("SELECT id,attribution_url FROM joke WHERE requires_current_extraction=0");
  for (const row of retained) {
    if (isManagedJokeUrl(str(row, "attribution_url"))) {
      await tx.run("UPDATE joke SET requires_current_extraction=1 WHERE id=?", [str(row, "id")]);
    }
  }
  return (await tx.run("DELETE FROM public_joke_pool WHERE joke_id IN (SELECT id FROM joke WHERE requires_current_extraction=1)")) > 0;
}

export async function putJoke(tx: Session, input: JokeInput) {
  if (input.fit === "pass" && !validateJokeFit(input.text).fits) throw new DbError("Joke failed deterministic fit");
  if (sha256(input.text) !== checkDigest(input.digest)) throw new DbError("Joke digest mismatch");
  const { id, created } = await ingestJoke(tx, input, false, input.fit === "fail");
  return { id, created };
}

export async function reviewJoke(tx: Session, id: string, jokeDigest: string, review: ReviewInput) {
  const row = required(await first(tx, `SELECT j.*,s.enabled,${proofExists} AS current_extraction
    FROM joke j JOIN source s ON s.id=j.source_id WHERE j.id=?`, [JOKE_ADAPTER_VERSION, id]), "Unknown joke");
  if (row.requires_current_extraction === 1 && row.current_extraction !== 1) throw new DbError("Joke requires current extraction evidence");
  if (row.state !== "candidate" || row.enabled !== 1 || row.digest !== jokeDigest || row.fit !== "pass" ||
      !validateJokeFit(str(row, "text")).fits) {
    throw new DbError("Joke is stale, disabled, or incomplete");
  }
  await recordReview(tx, id, "joke", jokeDigest, review);
  const state = review.decision === "pass" ? "approved" : review.decision === "reject" || review.attempt === 1 ? "rejected" : "candidate";
  await tx.run("UPDATE joke SET state=?,joke_review_id=?,reason=? WHERE id=?", [state, review.id, review.decision, id]);
  return { id, state };
}

export async function listApprovedJokes(tx: Session, limit: number) {
  const rows = await tx.query(`SELECT j.id,j.source_id,j.text,j.label,j.attribution_url,j.digest,j.canonical_digest,j.similarity_signature
    FROM joke j JOIN source s ON s.id=j.source_id WHERE j.state='approved' AND j.fit='pass' AND s.enabled=1
    AND (j.requires_current_extraction=0 OR ${proofExists}) ORDER BY j.id LIMIT ?`,
    [JOKE_ADAPTER_VERSION, integer(limit, "joke limit", 1, 1000)]);
  return rows.map(row => ({
    id: str(row, "id"), sourceId: str(row, "source_id"), text: str(row, "text"), label: str(row, "label"),
    attributionUrl: str(row, "attribution_url"), digest: str(row, "digest"), canonicalDigest: str(row, "canonical_digest"),
    similaritySignature: str(row, "similarity_signature"),
  }));
}

async function history(tx: Session, revision: number, activationBucket: number, ids: readonly string[]) {
  const previousAppearances: Record<string, number> = Object.create(null);
  const pending = new Set(ids);
  let previousBucket: string[] = [];
  let end = activationBucket - 1;
  const revisions = await tx.query(`SELECT p.revision,p.activation_bucket,s.prefix_length,s.cycle_length
    FROM joke_pool p JOIN public_joke_sequence s USING(revision)
    WHERE p.revision<? ORDER BY p.revision DESC`, [revision]);
  for (const [index, row] of revisions.entries()) {
    const start = num(row, "activation_bucket");
    const prefix = num(row, "prefix_length");
    const cycle = num(row, "cycle_length");
    const blocks = await tx.query(`SELECT b.block_index,j1.joke_id AS first_id,j2.joke_id AS second_id
      FROM public_joke_bucket b
      LEFT JOIN joke_member j1 ON j1.revision=b.revision AND j1.ordinal=b.first_ordinal
      LEFT JOIN joke_member j2 ON j2.revision=b.revision AND j2.ordinal=b.second_ordinal
      WHERE b.revision=? ORDER BY b.block_index`, [num(row, "revision")]);
    const delta = end - start;
    const priorIndex = sequenceIndex(delta, prefix, cycle);
    const latest = new Map<string, number>();
    for (const block of blocks) {
      const offset = num(block, "block_index");
      if (offset > delta) break;
      const appeared = start + offset + (offset < prefix ? 0 : Math.floor((delta - offset) / cycle) * cycle);
      const members = [optionalStr(block, "first_id"), optionalStr(block, "second_id")]
        .filter((id): id is string => id !== null);
      if (index === 0 && offset === priorIndex) previousBucket = members;
      for (const id of members) {
        if (pending.has(id) || previousBucket.includes(id)) latest.set(id, Math.max(latest.get(id) ?? -1, appeared));
      }
    }
    for (const id of previousBucket) previousAppearances[id] = activationBucket - 1;
    for (const [id, bucket] of latest) {
      if (pending.delete(id)) previousAppearances[id] = bucket;
    }
    if (!pending.size) break;
    end = start - 1;
  }
  return { previousAppearances, previousBucket, hasPrevious: revisions.length > 0 };
}

async function materializeSequence(tx: Session, revision: number, activationBucket: number, seed: string, ids: readonly string[]) {
  const previous = await history(tx, revision, activationBucket, ids);
  const input = { ids, revision: String(revision), seed, activationBucket };
  const checkpoint = previous.hasPrevious
    ? createChangedRotation({ ...input, ...previous })
    : createRotation(input);
  const { slotsByBucket, prefixLength, cycleLength } = compileRotation(checkpoint);
  const members = await tx.query("SELECT joke_id,ordinal FROM joke_member WHERE revision=?", [revision]);
  const ordinals = new Map(members.map(row => [str(row, "joke_id"), num(row, "ordinal")]));
  await tx.run("INSERT INTO joke_sequence VALUES (?,?,?)", [revision, seed, JSON.stringify(checkpoint)]);
  await tx.run("INSERT INTO public_joke_sequence VALUES (?,?,?)", [revision, prefixLength, cycleLength]);
  // A single bounded statement avoids up to 500 hosted statement round-trips.
  await tx.run(`INSERT INTO public_joke_bucket
    SELECT ?,CAST(key AS INTEGER),json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?)`,
    [revision, JSON.stringify(slotsByBucket.map(pair => pair.map(id => id === null ? null : ordinals.get(id))))]);
}

function isRedundant(existing: readonly ReturnType<typeof identifyJoke>[], identity: ReturnType<typeof identifyJoke>) {
  return existing.some(old => old.canonicalDigest === identity.canonicalDigest || areNearJokes(old.signature, identity.signature));
}

export async function migrateJokeSequences(tx: Session) {
  const pools = await tx.query("SELECT revision,activation_bucket FROM joke_pool ORDER BY revision");
  for (const pool of pools) {
    const revision = num(pool, "revision");
    const members = await tx.query(`SELECT m.joke_id,j.text,j.state,j.fit,s.enabled FROM joke_member m
      JOIN joke j ON j.id=m.joke_id JOIN source s ON s.id=j.source_id WHERE m.revision=? ORDER BY m.ordinal`, [revision]);
    const canonical: ReturnType<typeof identifyJoke>[] = [];
    for (const row of members) {
      const identity = identifyJoke(str(row, "text"));
      if (row.state !== "approved" || row.fit !== "pass" || row.enabled !== 1 || !identity.fit.fits || isRedundant(canonical, identity)) {
        await tx.run("DELETE FROM public_joke_pool WHERE revision=? AND joke_id=?", [revision, str(row, "joke_id")]);
      } else if (await first(tx, "SELECT 1 FROM public_joke_pool WHERE revision=? AND joke_id=?", [revision, str(row, "joke_id")])) {
        canonical.push(identity);
      }
    }
    // Legacy rows may contain caller-supplied checkpoints. Public readers only need the block projection.
    await tx.run("UPDATE public_joke_pool_state SET checkpoint='[]' WHERE revision=?", [revision]);
    await materializeSequence(tx, revision, num(pool, "activation_bucket"), `legacy-jokes-${revision}`, members.map(row => str(row, "joke_id")));
  }
  return pools.length > 0;
}

async function buildPool(tx: Session, now: number, input: BuildJokePoolInput, legacy?: JokePoolInput) {
  const previous = await first(tx, "SELECT revision,activation_bucket FROM joke_pool ORDER BY revision DESC LIMIT 1");
  const nextBoundary = Math.floor(now / JOKE_BUCKET_MS) + (previous ? 1 : 0);
  const bucket = integer(input.activationBucket, "joke activation bucket", 0, Math.floor(Number.MAX_SAFE_INTEGER / JOKE_BUCKET_MS));
  const seed = nonempty(input.seed, "joke sequence seed");
  const ids = [...input.jokeIds];
  array(ids, "pool membership", 500);
  if (new Set(ids).size !== ids.length) throw new DbError("Pool membership has duplicate jokes");
  if (previous && num(previous, "activation_bucket") >= bucket) {
    const existing = !legacy && await first(tx, "SELECT revision FROM joke_pool WHERE activation_bucket=?", [bucket]);
    if (existing) {
      const revision = num(existing, "revision");
      const stored = await first(tx, "SELECT seed FROM joke_sequence WHERE revision=?", [revision]);
      const members = await tx.query("SELECT joke_id FROM joke_member WHERE revision=? ORDER BY ordinal", [revision]);
      if (stored?.seed === seed && JSON.stringify(members.map(row => row.joke_id)) === JSON.stringify(ids)) {
        return { revision, activationBucket: bucket, created: false };
      }
    }
    throw new DbError("Pool activation must advance");
  }
  integer(bucket, "joke activation bucket", nextBoundary);
  const archived = await first(tx, "SELECT revision FROM joke_plan_archive ORDER BY revision DESC LIMIT 1");
  const revision = integer(Math.max(previous ? num(previous, "revision") : 0, archived ? num(archived, "revision") : 0) + 1,
    "joke pool revision", 1);
  const rows = await tx.query(`SELECT j.text
    FROM json_each(?) requested JOIN joke j ON j.id=requested.value JOIN source s ON s.id=j.source_id
    WHERE j.state='approved' AND j.fit='pass' AND s.enabled=1 AND (j.requires_current_extraction=0 OR ${proofExists})
    ORDER BY CAST(requested.key AS INTEGER)`, [JSON.stringify(ids), JOKE_ADAPTER_VERSION]);
  const unique: ReturnType<typeof identifyJoke>[] = [];
  if (rows.length !== ids.length) throw new DbError("Joke is not approved and fit");
  for (const row of rows) {
    const identity = identifyJoke(str(row, "text"));
    if (!identity.fit.fits) throw new DbError("Joke is not approved and fit under the current rules");
    if (isRedundant(unique, identity)) {
      throw new DbError("Pool membership contains redundant jokes");
    }
    unique.push(identity);
  }
  const checkpoint = legacy ? array(legacy.checkpoint, "pool checkpoint", 500) : "[]";
  const algorithmVersion = legacy ? nonempty(legacy.algorithmVersion, "pool algorithm version") : JOKE_ROTATION_VERSION;
  await tx.run("INSERT INTO joke_pool VALUES (?,?,?,?)", [revision, bucket, checkpoint, algorithmVersion]);
  await tx.run("INSERT INTO public_joke_pool_state VALUES (?,?,?,?)", [revision, bucket, "[]", algorithmVersion]);
  await tx.run(`INSERT INTO joke_member SELECT ?,value,CAST(key AS INTEGER) FROM json_each(?)`, [revision, JSON.stringify(ids)]);
  await tx.run(`INSERT INTO public_joke_pool SELECT ?,m.ordinal,j.id,j.text,j.label,j.attribution_url
    FROM joke_member m JOIN joke j ON j.id=m.joke_id WHERE m.revision=?`, [revision, revision]);
  await materializeSequence(tx, revision, bucket, seed, ids);
  return { revision, activationBucket: bucket, created: true };
}

export async function buildJokePool(tx: Session, now: number, input: BuildJokePoolInput) {
  const result = await buildPool(tx, now, input);
  if (result.created) await emitChange(tx, now, "jokes");
  return { revision: result.revision, activationBucket: result.activationBucket };
}

export async function createJokePool(tx: Session, now: number, input: JokePoolInput) {
  const result = await buildPool(tx, now, {
    activationBucket: input.activationBucket, seed: `legacy-jokes-${input.activationBucket}`, jokeIds: input.jokeIds,
  }, input);
  await emitChange(tx, now, "jokes");
  return { revision: result.revision, activationBucket: result.activationBucket };
}

async function archiveFuturePool(tx: Session, revision: number, now: number) {
  await expectChange(tx, `INSERT INTO joke_plan_archive
    SELECT p.revision,p.activation_bucket,p.algorithm_version,p.checkpoint,s.seed,s.checkpoint,
      (SELECT json_group_array(json_object('id',joke_id,'ordinal',ordinal)) FROM (
        SELECT joke_id,ordinal FROM joke_member WHERE revision=p.revision ORDER BY ordinal
      )), ?
    FROM joke_pool p JOIN joke_sequence s USING(revision) WHERE p.revision=?`, [now, revision]);
  await tx.run("DELETE FROM public_joke_bucket WHERE revision=?", [revision]);
  await tx.run("DELETE FROM public_joke_sequence WHERE revision=?", [revision]);
  await tx.run("DELETE FROM public_joke_pool WHERE revision=?", [revision]);
  await tx.run("DELETE FROM public_joke_pool_state WHERE revision=?", [revision]);
  await tx.run("DELETE FROM joke_sequence WHERE revision=?", [revision]);
  await tx.run("DELETE FROM joke_member WHERE revision=?", [revision]);
  await tx.run("DELETE FROM joke_pool WHERE revision=?", [revision]);
}

export async function sourceOffJokes(tx: Session, now: number, sourceId: string) {
  const currentBucket = Math.floor(now / JOKE_BUCKET_MS);
  const affected = await first(tx, `SELECT 1 FROM public_joke_pool m JOIN public_joke_pool_state p USING(revision)
    JOIN joke j ON j.id=m.joke_id WHERE j.source_id=? AND (p.activation_bucket>? OR p.activation_bucket=(
      SELECT MAX(activation_bucket) FROM public_joke_pool_state WHERE activation_bucket<=?
    )) LIMIT 1`, [sourceId, currentBucket, currentBucket]);
  await tx.run("DELETE FROM public_joke_pool WHERE joke_id IN (SELECT id FROM joke WHERE source_id=?)", [sourceId]);
  await tx.run("UPDATE joke SET state='withdrawn',reason='source-off' WHERE source_id=? AND state<>'withdrawn'", [sourceId]);
  if (!affected) return;

  const boundary = currentBucket + 1;
  if (boundary > Math.floor(Number.MAX_SAFE_INTEGER / JOKE_BUCKET_MS)) return;
  const scheduled = await tx.query(`SELECT p.revision,p.activation_bucket,s.seed FROM joke_pool p
    JOIN joke_sequence s USING(revision) WHERE p.activation_bucket>=? ORDER BY p.activation_bucket`, [boundary]);
  const immediate = await first(tx, `SELECT p.revision,p.activation_bucket,s.seed FROM joke_pool p
    JOIN joke_sequence s USING(revision) WHERE p.activation_bucket=? OR p.activation_bucket=(
      SELECT MAX(activation_bucket) FROM joke_pool WHERE activation_bucket<=?
    ) ORDER BY p.activation_bucket DESC LIMIT 1`, [boundary, currentBucket]);
  const plans = immediate && num(immediate, "activation_bucket") < boundary ? [immediate, ...scheduled] : scheduled;
  const replacements = [];
  for (const plan of plans) {
    const revision = num(plan, "revision");
    const members = await tx.query("SELECT joke_id FROM public_joke_pool WHERE revision=? ORDER BY ordinal", [revision]);
    replacements.push({ seed: str(plan, "seed"), jokeIds: members.map(row => str(row, "joke_id")),
      activationBucket: Math.max(boundary, num(plan, "activation_bucket")) });
  }
  // No future revision has been active. Archive its exact plan before rebuilding
  // against the corrected timeline so historical checkpoints remain immutable.
  for (const plan of scheduled) await archiveFuturePool(tx, num(plan, "revision"), now);
  for (const plan of replacements) await buildPool(tx, now, plan);
}
