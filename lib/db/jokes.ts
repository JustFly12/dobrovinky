import { createHash } from "node:crypto";
import { validateJokeFit } from "../joke-fit";
import type { Session } from "./connection";
import { recordReview } from "./discovery";
import { array, checkDigest, DbError, emitChange, first, https, integer, nonempty, num, required, str } from "./store";
import type { JokeInput, JokePoolInput, ReviewInput } from "./types";

export async function putJoke(tx: Session, input: JokeInput) {
  if (!await first(tx, "SELECT 1 FROM source WHERE id=? AND kind='joke' AND enabled=1", [input.sourceId])) {
    throw new DbError("Joke source is disabled");
  }
  const raw = nonempty(input.text, "joke text", 4096);
  if (input.fit === "pass" && !validateJokeFit(raw).fits) throw new DbError("Joke failed deterministic fit");
  if (createHash("sha256").update(raw, "utf8").digest("hex") !== checkDigest(input.digest)) throw new DbError("Joke digest mismatch");
  const key = nonempty(input.itemKey, "joke item key");
  const seen = await first(tx, "SELECT joke_id FROM joke_discovery WHERE source_id=? AND item_key=?", [input.sourceId, key]);
  if (seen) return { id: str(seen, "joke_id"), created: false };
  const duplicates = await tx.query("SELECT id FROM joke WHERE digest=? OR canonical_digest=?",
    [input.digest, checkDigest(input.canonicalDigest)]);
  if (duplicates.length > 1) throw new DbError("Conflicting joke identities");
  const id = duplicates[0] ? str(duplicates[0], "id") : nonempty(input.id, "joke ID");
  const created = !duplicates.length;
  if (created) {
    await tx.run(`INSERT INTO joke (id,source_id,item_key,attribution_url,label,text,digest,canonical_digest,similarity_signature,
      provenance,fit_rules_version,fit,state,reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, input.sourceId, key, https(input.attributionUrl, "joke attribution"), nonempty(input.label, "joke label"), raw,
        input.digest, input.canonicalDigest, nonempty(input.similaritySignature, "joke similarity signature", 8192),
        nonempty(input.provenance, "joke provenance", 2048), nonempty(input.fitRulesVersion, "joke fit rules"), input.fit,
        input.fit === "pass" ? "candidate" : "rejected", input.fit === "pass" ? null : "fit"]);
  }
  await tx.run("INSERT INTO joke_discovery VALUES (?,?,?,?)", [input.sourceId, key, id, created ? null : "duplicate"]);
  return { id, created };
}

export async function reviewJoke(tx: Session, id: string, jokeDigest: string, review: ReviewInput) {
  const row = required(await first(tx, "SELECT j.*,s.enabled FROM joke j JOIN source s ON s.id=j.source_id WHERE j.id=?", [id]), "Unknown joke");
  if (row.state !== "candidate" || row.enabled !== 1 || row.digest !== jokeDigest || row.fit !== "pass") {
    throw new DbError("Joke is stale, disabled, or incomplete");
  }
  await recordReview(tx, id, "joke", jokeDigest, review);
  const state = review.decision === "pass" ? "approved" : review.decision === "reject" || review.attempt === 1 ? "rejected" : "candidate";
  await tx.run("UPDATE joke SET state=?,joke_review_id=?,reason=? WHERE id=?", [state, review.id, review.decision, id]);
  return { id, state };
}

export async function listApprovedJokes(tx: Session, limit: number) {
  const rows = await tx.query(`SELECT j.id,j.source_id,j.text,j.label,j.attribution_url,j.digest,j.canonical_digest,j.similarity_signature
    FROM joke j JOIN source s ON s.id=j.source_id WHERE j.state='approved' AND s.enabled=1 ORDER BY j.id LIMIT ?`,
    [integer(limit, "joke limit", 1, 1000)]);
  return rows.map(row => ({
    id: str(row, "id"), sourceId: str(row, "source_id"), text: str(row, "text"), label: str(row, "label"),
    attributionUrl: str(row, "attribution_url"), digest: str(row, "digest"), canonicalDigest: str(row, "canonical_digest"),
    similaritySignature: str(row, "similarity_signature"),
  }));
}

export async function createJokePool(tx: Session, now: number, input: JokePoolInput) {
  const bucket = integer(input.activationBucket, "joke activation bucket", Math.floor(now / 600_000));
  const checkpoint = array(input.checkpoint, "pool checkpoint", 500);
  const algorithm = nonempty(input.algorithmVersion, "pool algorithm version");
  array(input.jokeIds, "pool membership", 500);
  if (new Set(input.jokeIds).size !== input.jokeIds.length) throw new DbError("Pool membership has duplicate jokes");
  const previous = await first(tx, "SELECT * FROM joke_pool ORDER BY revision DESC LIMIT 1");
  if (previous && num(previous, "activation_bucket") >= bucket) throw new DbError("Pool activation must advance");
  const revision = integer((previous ? num(previous, "revision") : 0) + 1, "joke pool revision", 1);
  await tx.run("INSERT INTO joke_pool VALUES (?,?,?,?)", [revision, bucket, checkpoint, algorithm]);
  await tx.run("INSERT INTO public_joke_pool_state VALUES (?,?,?,?)", [revision, bucket, checkpoint, algorithm]);
  for (const [ordinal, id] of input.jokeIds.entries()) {
    const row = required(await first(tx, `SELECT j.text,j.label,j.attribution_url FROM joke j JOIN source s ON s.id=j.source_id
      WHERE j.id=? AND j.state='approved' AND j.fit='pass' AND s.enabled=1`, [id]), "Joke is not approved and fit");
    await tx.run("INSERT INTO joke_member VALUES (?,?,?)", [revision, id, ordinal]);
    await tx.run("INSERT INTO public_joke_pool VALUES (?,?,?,?,?,?)",
      [revision, ordinal, id, str(row, "text"), str(row, "label"), str(row, "attribution_url")]);
  }
  await emitChange(tx, now, "jokes");
  return { revision, activationBucket: bucket };
}
