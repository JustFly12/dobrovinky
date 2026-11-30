import { expect, it } from "vitest";
import { computeTranslationEvidenceDigest } from "../../lib/db/publication";
import { translateArticle, type TranslationClient } from "../../worker/editorial/translation";

const original = { language: "en", headline: "Local garden opens", perex: "The school planted a garden.",
  paragraphs: ["The gardener Ada planted 1,200 trees in May.", "Each row measures 5 km."], captions: ["The garden in 2024."] };
const input = { id: "czech", original, extractionId: "garden-v1", extractionDigest: "a".repeat(64), fullReviewId: "full-review" };
const czech = ["Otevřeli místní zahradu", "Škola vysadila zahradu.",
  "Zahradnice Ada v květnu vysadila 1 200 stromů.", "Každý řádek měří 5 km.", "Zahrada v roce 2024."];
type Segment = { id: string; text: string };
type Options = { change?: (segments: Segment[]) => Segment[]; verdicts?: string[]; evidence?: string[]; strong?: string };
function recorded({ change, verdicts = ["pass"], evidence = [], strong }: Options = {}): TranslationClient {
  const dictionary = new Map([original.headline, original.perex, ...original.paragraphs, ...original.captions].map((s, i) => [s, czech[i]]));
  return {
    strongerModel: strong,
    async request(purpose, request, attempt) {
      const data = JSON.parse(request.input);
      if (purpose === "translation") {
        const segments = data.segments.map((s: Segment) => ({ id: s.id, text: dictionary.get(s.text) ?? "Místní zahrada." }));
        return { model: "recorded", output: { snapshot: data.snapshot, segments: change ? change(segments) : segments } };
      }
      evidence.push(data.evidenceDigest);
      const decision = verdicts[attempt];
      return { model: attempt ? strong ?? "recorded" : "recorded", usageId: attempt ? "confirmed-strong" : "confirmed",
        output: { snapshot: data.snapshot, decision, issues: decision === "pass" ? [] : ["Incorrect attribution."] } };
    },
  };
}
it("keeps the original and certifies the exact paired Czech text after independent fidelity", async () => {
  const evidence: string[] = [];
  const saved = structuredClone(input);
  const result = await translateArticle(input, recorded({ evidence }));
  expect(result).toMatchObject({ language: "cs", paragraphs: czech.slice(2, 4), captions: [czech[4]],
    extractionId: "garden-v1", fullReviewId: "full-review", deterministicFidelity: "pass", semanticFidelity: "pass" });
  expect(evidence).toEqual([computeTranslationEvidenceDigest(result!)]);
  expect(result!.fidelityDigest).toBe(evidence[0]);
  expect(input).toEqual(saved);
});
it.each([
  ["disappearing number", "1 200", ""], ["altered quantity", "1 200", "12 000"], ["altered date", "květnu", "červnu"],
  ["changed unit", "5 km", "5 kg"], ["changed name", "Ada", "Eva"], ["invented name", "Ada", "Ada a Marta"],
  ["moved numbers", "1 200", "2024"], ["inverted sign", "5 km", "−5 km"],
])("holds a pair with a %s before the semantic call", async (_label, from, to) => {
  const evidence: string[] = [];
  await expect(translateArticle(input, recorded({ change: rows => rows.map(s => ({ ...s, text: s.text.replace(from, to) })), evidence }))).rejects.toThrow();
  expect(evidence).toEqual([]);
});
it("holds incomplete or reordered blocks even with the original number of paragraphs", async () => {
  for (const change of [(rows: Segment[]) => rows.slice(0, -1), (rows: Segment[]) => rows.toReversed(),
    (rows: Segment[]) => rows.map(s => ({ ...s, id: "headline" }))]) {
    await expect(translateArticle(input, recorded({ change }))).rejects.toThrow();
  }
});
it("holds an adverse semantic review unless one distinct configured stronger model clears it", async () => {
  await expect(translateArticle(input, recorded({ verdicts: ["hold", "pass"] }))).rejects.toThrow();
  for (const options of [{ verdicts: ["hold", "hold"], strong: "strong" }, { verdicts: ["hold", "pass"], strong: "recorded" }]) {
    await expect(translateArticle(input, recorded(options))).rejects.toThrow();
  }
  const evidence: string[] = [];
  const result = await translateArticle(input, recorded({ verdicts: ["hold", "pass"], strong: "strong", evidence }));
  expect(result?.escalationUsageId).toBe("confirmed-strong");
  expect(evidence).toEqual([result!.fidelityDigest, result!.fidelityDigest]);
});
it("requires a fresh semantic result bound to the exact pair", async () => {
  const client = recorded();
  const request = client.request;
  client.request = async (purpose, prompt, attempt) => purpose === "translation" ? request(purpose, prompt, attempt)
    : { model: "recorded", output: { snapshot: "b".repeat(64), decision: "pass", issues: [] } };
  await expect(translateArticle(input, client)).rejects.toThrow();
});
it("keeps the original paragraph/caption boundary if the caller changes its array during a call", async () => {
  const mutable = structuredClone(input);
  const client = recorded();
  const request = client.request;
  client.request = async (...args) => {
    mutable.original.paragraphs.length = 0;
    return request(...args);
  };
  const result = await translateArticle(mutable, client);
  expect(result?.paragraphs).toEqual(czech.slice(2, 4));
  expect(result?.captions).toEqual([czech[4]]);
});
it("requires the same units on each amount, including compound units", async () => {
  const sample = structuredClone(input);
  sample.original.paragraphs[1] = "It travels 5 km/h for 2 days.";
  const client = recorded();
  const request = client.request;
  client.request = async (purpose, prompt, attempt) => {
    const result = await request(purpose, prompt, attempt);
    if (purpose === "translation") {
      const { segments } = result.output as { segments: Segment[] };
      segments.find(s => s.id === "p1")!.text = "Po dobu 5 km urazí 2 dny.";
    }
    return result;
  };
  await expect(translateArticle(sample, client)).rejects.toThrow();
});
it("holds an unchanged foreign original even if the fidelity reply would pass", async () => {
  const client = recorded();
  const request = client.request;
  client.request = async (purpose, prompt, attempt) => purpose === "translation"
    ? { model: "recorded", output: { snapshot: JSON.parse(prompt.input).snapshot, segments: JSON.parse(prompt.input).segments } }
    : request(purpose, prompt, attempt);
  const sample = { ...input, original: { language: "en", headline: "Local garden opens", perex: "The town planted trees.",
    paragraphs: ["Children drew the garden."], captions: [] } };
  await expect(translateArticle(sample, client)).rejects.toThrow();
});
it.each([
  ["They opened a garden for families.", "Otevřeli zahradu pro rodiny.", true],
  ["They opened a garden for 5 children.", "Otevřeli zahradu pro 5 dětí.", true],
  ["They opened the garden on Dec 5.", "Zahradu otevřeli 5. pro.", true],
  ["They opened the garden on Nov 5.", "Zahradu otevřeli 5. pro.", false],
])("distinguishes a Czech preposition from a dated month in %s", async (source, target, faithful) => {
  const sample = structuredClone(input);
  sample.original.paragraphs[1] = source;
  const client = recorded();
  const request = client.request;
  client.request = async (purpose, prompt, attempt) => {
    const result = await request(purpose, prompt, attempt);
    if (purpose === "translation") {
      const { segments } = result.output as { segments: Segment[] };
      segments.find(s => s.id === "p1")!.text = target;
    }
    return result;
  };
  const operation = translateArticle(sample, client);
  if (faithful) expect((await operation)?.paragraphs[1]).toBe(target);
  else await expect(operation).rejects.toThrow("grounding");
});
it("translates long originals in aligned chunks and checks the whole pair", async () => {
  const paragraphs = Array.from({ length: 60 }, () => "A local garden. ".repeat(20));
  const chunks: string[][] = [];
  const client = recorded();
  const request = client.request;
  client.request = async (purpose, prompt, attempt) => {
    if (purpose === "translation") chunks.push(JSON.parse(prompt.input).segments.map((s: Segment) => s.id));
    return request(purpose, prompt, attempt);
  };
  const result = await translateArticle({ ...input, original: { ...original, paragraphs } }, client);
  expect(chunks.length).toBeGreaterThan(1);
  expect(result?.paragraphs).toHaveLength(60);
  expect(new Set(chunks.flat()).size).toBe(63);
});
it("skips model calls for a native Czech original", async () => {
  const result = await translateArticle({ ...input, original: { ...original, language: "cs-CZ" } },
    { async request() { throw new Error("unexpected model call"); } });
  expect(result).toBeUndefined();
});
