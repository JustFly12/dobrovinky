import type { Row, Session } from "./connection";
import { digest, first, num, optionalStr, str } from "./store";
import { renditionRoles, type RenditionInput } from "./types";

// Keep this fingerprint stable for migration 0012 and previously committed image reviews.
export function imageRenditionEvidenceV1(itemDigest: string, imageId: string, imageDigest: string, rows: Row[]) {
  return digest([itemDigest, imageId, imageDigest, rows.map(r =>
    [r.role, r.object_key, r.url, r.digest, r.bytes, r.width, r.height, r.recipe_version])]);
}

export async function insertPublishedMediaGrant(tx: Session, rendition: Row) {
  await tx.run(`INSERT INTO public_media_grant (digest,role,object_key,bytes) VALUES (?,?,?,?)
    ON CONFLICT(digest,role,object_key) DO NOTHING`,
    [str(rendition, "digest"), str(rendition, "role"), str(rendition, "object_key"), num(rendition, "bytes")]);
}

function hasHistoricalDeliveryBinding(rendition: Row) {
  const origin = optionalStr(rendition, "delivery_origin");
  if (!origin) return false;
  const parsed = URL.parse(origin);
  // Migration 0012 recognizes the schema-11 origin-only delivery contract.
  return parsed?.protocol === "https:" && parsed.origin === origin &&
    rendition.url === `${origin}/${str(rendition, "digest")}/${str(rendition, "role")}.webp`;
}

// Called only by migration 0012. Projection rebuilds and release retries must never rerun it.
export async function backfillPublishedMediaGrants(tx: Session) {
  const releases = await tx.query(`SELECT a.image_id,a.released_at,e.digest AS extraction_digest,
      i.digest AS image_digest,r.digest AS review_digest
    FROM image_use u
    JOIN article a ON a.id=u.article_id AND a.image_id=u.image_id AND a.category_id=u.category_id
      AND a.release_seq=u.release_seq AND a.released_at=u.used_at
    JOIN image i ON i.id=u.image_id AND i.family=u.family
    JOIN extraction e ON e.id=a.extraction_id AND e.item_id=a.item_id AND e.outcome='clean'
    JOIN review r ON r.id=a.image_review_id AND r.item_id=a.item_id AND r.stage='image' AND r.decision='pass'
    WHERE a.state IN ('published','withdrawn') ORDER BY u.release_seq`);
  for (const release of releases) {
    const imageId = str(release, "image_id");
    // Include unavailable roles when verifying the old manifest, but grant only retained verified objects.
    const rows = await tx.query(`SELECT r.role,r.object_key,r.url,r.digest,r.bytes,r.width,r.height,r.recipe_version,r.delivery_origin,
        (r.verified=1 AND o.state='ready' AND o.digest=r.digest AND o.bytes=r.bytes
          AND o.verified_at IS NOT NULL AND o.created_at<=?) AS retained
      FROM rendition r JOIN stored_object o ON o.key=r.object_key WHERE r.image_id=? ORDER BY r.role`,
      [num(release, "released_at"), imageId]);
    if (rows.length !== renditionRoles.length || release.review_digest !== imageRenditionEvidenceV1(
      str(release, "extraction_digest"), imageId, str(release, "image_digest"), rows,
    )) continue;
    for (const rendition of rows) {
      if (rendition.retained === 1 && hasHistoricalDeliveryBinding(rendition)) await insertPublishedMediaGrant(tx, rendition);
    }
  }
}

/** The trusted caller derives objectKey from its configured store, never from request data. */
export async function lookupPublishedMediaGrant(tx: Session, {
  digest: encodedDigest, role, objectKey,
}: Pick<RenditionInput, "digest" | "role" | "objectKey">): Promise<number | null> {
  if (!/^[0-9a-f]{64}$/.test(encodedDigest) || !renditionRoles.includes(role) || objectKey.length > 768) return null;
  const row = await first(tx, `SELECT g.bytes FROM public_media_grant g JOIN stored_object o ON o.key=g.object_key
    WHERE g.digest=? AND g.role=? AND g.object_key=? AND o.state='ready'
      AND o.verified_at IS NOT NULL AND o.digest=g.digest AND o.bytes=g.bytes`, [encodedDigest, role, objectKey]);
  return row ? num(row, "bytes") : null;
}
