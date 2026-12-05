import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { createMigrator } from "../../lib/db/migrator";
import { renditionRoles } from "../../lib/db/types";
import { createWriter } from "../../lib/db/writer";
import { pilots } from "../../lib/ingestion/sources";
import { imageVerifier } from "../../worker/editorial/image";
import { createEditorialModel, editorialRequestIdentity, hash } from "../../worker/editorial/model";
import type { ImageReviewRequest } from "../../worker/images/prepare";

const at = Date.UTC(2026, 11, 5, 12);
const day = "2026-12-05";
const binding = "759a84a1a118e5b9c9ae367323e91157853c08a2b3cfa9f18887c609c13eed43";
const wrongBinding = binding.replace("e5b9", "e9b5");
const legacyImage = editorialRequestIdentity("editorial-vision/2/" + binding, "image", 0);
// Payload fingerprints captured from the pre-upgrade worker using this fixture.
const legacyPayload = "08ff40d59558b8df49a5423397375f9331db101d5d04dc2f7a1023fee842dd1a";
const publisherPayload = "5ce5b0758a0ff10c38ce482c016903772edee18d23a0dbf2aa512f3e54884abc";
const cleanups: Array<() => void> = [];
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });

const output = {
  binding, safe: true, relevant: true, credited: true, depicts: "contextual-illustration",
  alt: "Testovací snímek lesa", crops: Object.fromEntries(renditionRoles.map(role => [role, true])),
};

async function fixture(modelOutput = output) {
  const dir = mkdtempSync(join(tmpdir(), "dobrovinky-image-binding-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const target = { kind: "local" as const, filename: join(dir, "test.sqlite") };
  const migrator = createMigrator(target);
  try { await migrator.migrate(); } finally { migrator.close(); }
  const writer = createWriter(target, { clock: () => at });
  cleanups.push(writer.close);
  const { source, publisher } = pilots[0];
  await writer.putSource({ ...source, enabled: true });
  await writer.putPublisher({ ...publisher, enabled: true });
  const fence = (await writer.claim({ job: "image", owner: "fixture", ttlMs: 120_000, dueAt: at }))!;
  const sourceUrl = "https://sciencemag.cz/test-image/";
  const item = await writer.upsertItem(fence, source.id, {
    id: "image-item", publisherId: publisher.id, canonicalUrl: sourceUrl,
    headline: "Les pomáhá městu", language: "cs", observedAt: at, contentDigest: hash("source"),
    cluster: { id: "image-cluster", fingerprint: hash("cluster"), headlineTokens: "les" },
  });
  const payloads: string[] = [];
  const model = createEditorialModel({
    writer, apiKey: "fixture", projectId: "proj_fixture", journalPath: join(dir, "journal"),
    primary: { model: "fixture", priceVersion: "fixture", expiresAt: at + 100_000, contextTokens: 10_000,
      maxOutputTokens: 500, inputMicroUsdPerMillion: 100, outputMicroUsdPerMillion: 100 },
    now: () => at,
    transport: async (_url, init) => {
      payloads.push(String(init?.body));
      return Response.json({ model: "fixture", id: "fixture-receipt", status: "completed",
        usage: { input_tokens: 100, output_tokens: 100 },
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(modelOutput) }] }] });
    },
  });
  const request: ImageReviewRequest = {
    binding, storyId: item.id, recipeVersion: "fixture",
    story: { id: "extraction", extractedDigest: hash("extraction"), sourceUrl, language: "cs",
      headline: "Les pomáhá městu", perex: "Výsadba proběhla na jaře.", paragraphs: ["Stromy již rostou."], captions: [] },
    provenance: { origin: "commons", sourceId: "fixture-images", sourcePageUrl: "https://example.org/photo",
      assetUrl: "https://example.org/photo.webp", credit: "Fixture" },
    original: Buffer.from("original"),
    crops: renditionRoles.map(role => ({ role, bytes: Buffer.from(role), digest: hash(role), width: 100, height: 100 })),
  };
  return { writer, fence, request, payloads, verify: imageVerifier(model, writer, fence, item) };
}

test("fresh indexed vision allows exactly the requested binding in the strict provider schema", async () => {
  const f = await fixture();
  const review = await f.verify(f.request, new AbortController().signal);
  expect(f.payloads).toHaveLength(1);
  const format = JSON.parse(f.payloads[0]).text.format;
  expect(format).toMatchObject({ strict: true, schema: { properties: {
    binding: { type: "string", enum: [binding] },
  } } });
  expect(review).toMatchObject({ binding, version: "editorial-vision/3",
    usageId: editorialRequestIdentity("editorial-vision/3/" + binding, "image", 0).requestId });
});

test("indexed vision rejects a transposed binding even when the response otherwise approves the photo", async () => {
  const f = await fixture({ ...output, binding: wrongBinding });
  expect(await f.verify(f.request, new AbortController().signal)).toBeNull();
  expect(f.payloads).toHaveLength(1);
});

test("publisher vision preserves its provider payload and unversioned usage subject", async () => {
  const f = await fixture({ ...output, depicts: "actual-subject" });
  const review = await f.verify({ ...f.request, provenance: { ...f.request.provenance, origin: "publisher" } },
    new AbortController().signal);
  expect(f.payloads).toHaveLength(1);
  expect(hash(f.payloads[0])).toBe(publisherPayload);
  expect(review).toMatchObject({ binding, version: "editorial-vision/1", depicts: "actual-subject",
    usageId: editorialRequestIdentity(binding, "image", 0).requestId });
});

test.each(["confirmed", "reserved", "unknown"] as const)("preserves an existing indexed v2 %s request", async status => {
  const f = await fixture();
  await f.writer.reserveUsage(f.fence, {
    ...legacyImage, purpose: "image", model: "fixture", priceVersion: "fixture", maxInputTokens: 10_000,
    maxOutputTokens: 500, otherBillableUnits: 0, evidenceDigest: legacyPayload, boundMicroUsd: 2, possibleChargedDays: [day],
  });
  if (status === "confirmed") {
    await f.writer.confirmEditorialResult(f.fence, legacyImage.requestId, legacyPayload, output, {
      kind: "confirmed", chargedDay: day, inputTokens: 100, outputTokens: 100, cachedTokens: 0, actualOtherBillableUnits: 0,
      actualMicroUsd: 1, evidence: "confirmed-fixture",
    });
    expect(await f.verify(f.request, new AbortController().signal)).toMatchObject({
      binding, version: "editorial-vision/2", usageId: legacyImage.requestId,
    });
  } else {
    if (status === "unknown") await f.writer.settleUsage(f.fence, legacyImage.requestId, { kind: "unknown" });
    await expect(f.verify(f.request, new AbortController().signal)).rejects.toThrow("Model attempt already consumed");
  }
  expect(f.payloads).toHaveLength(0);
  expect(await f.writer.hasEditorialUsage([
    editorialRequestIdentity("editorial-vision/3/" + binding, "image", 0).requestId,
  ])).toBe(false);
});
