import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";

const script = resolve("scripts/editorial/evaluate-fidelity.py");
type Row = {
  case_id: string;
  group: string;
  origin: string;
  bindings: Record<string, { sha256: string; pointers: string[] }>;
  label: string;
};

function bindings() {
  const result = spawnSync("python3", [script, "--template"], { encoding: "utf8" });
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as { cases: Row[] };
}

function evaluate(cases: Row[]) {
  const document = { ...bindings(), receipt_id: "contract-test", cases };
  const directory = mkdtempSync(join(tmpdir(), "dobrovinky-t403-"));
  try {
    const path = join(directory, "receipt.json");
    writeFileSync(path, JSON.stringify(document));
    return spawnSync("python3", [script, path], { encoding: "utf8" });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("lists the nine provisional cases and preserves the two source groups", () => {
  const { cases } = bindings();
  expect(cases.map(row => [row.case_id, row.group, row.origin])).toEqual([
    ...["S1", "S2", "S3", "S4", "S5"].map(id => [id, "snow-leopard", "observed"]),
    ...["P1", "P2", "P3"].map(id => [id, "pontevedra", "observed"]),
    ["P4", "pontevedra", "synthetic"],
  ]);
});

test("rejects a synthetic case bound to its unchanged draft, an edited pointer or an edited digest", () => {
  const { cases } = bindings();
  const [, , , , , paired, , , synthetic] = cases;
  synthetic.bindings.candidate = paired.bindings.candidate;
  const wrongDraft = evaluate([synthetic]);
  expect(wrongDraft.status).toBe(2);
  expect(wrongDraft.stderr).toContain("P4: evidence binding mismatch");

  paired.bindings.source.pointers = ["/paragraphs/17"];
  const wrongPointer = evaluate([paired]);
  expect(wrongPointer.status).toBe(2);
  expect(wrongPointer.stderr).toContain("P1: evidence binding mismatch");

  const [species] = cases;
  species.bindings.checker.sha256 = "0".repeat(64);
  const wrongDigest = evaluate([species]);
  expect(wrongDigest.status).toBe(2);
  expect(wrongDigest.stderr).toContain("S1: evidence binding mismatch");
});

test("rejects duplicate claims and cross-group receipts before reading private evidence", () => {
  const { cases: [first] } = bindings();
  const duplicate = evaluate([first, first]);
  expect(duplicate.status).toBe(2);
  expect(duplicate.stderr).toContain("S1: duplicate case");
  const crossGroup = evaluate([{ ...first, group: "pontevedra" }]);
  expect(crossGroup.status).toBe(2);
  expect(crossGroup.stderr).toContain("S1: group or origin mismatch");
});

test("reports all missing coverage with an empty receipt", () => {
  const result = evaluate([]);
  expect(result.status, result.stderr).toBe(0);
  const report = JSON.parse(result.stdout);
  expect(report.groups["snow-leopard"].candidates["snow-automatic"].observed.missing).toEqual(["S1"]);
  expect(report.groups.pontevedra.candidates["pontevedra-counterfactual"].synthetic.missing).toEqual(["P4"]);
});

const hasLocalArchive = [
  ".local/direct-news-launch/news.sqlite",
  ".local/direct-news-launch/one-story-review-v2.json",
  ".local/pilot-20261204/pontevedra-review/revised/draft.json",
  ".local/pilot-20261204/pontevedra-review/revised/verification/summary.json",
  ".local/research/html/ed7aed7a8831e4024501b5b2e574958d5f555565bf6cd33ad5bb0d3c56c505cf.html",
].every(path => existsSync(path));

test.skipIf(!hasLocalArchive)("binds retained evidence and tallies observed claims separately from the synthetic exercise", () => {
  const { cases } = bindings();
  const [species, , , , , perex, deliveries, , synthetic] = cases;
  const result = evaluate([
    { ...species, label: "flagged" },
    { ...perex, label: "flagged" },
    { ...deliveries, label: "unresolved" },
    { ...synthetic, label: "unflagged" },
  ]);
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout).groups).toMatchObject({
    "snow-leopard": {
      candidates: {
        "snow-automatic": { observed: { material_errors_flagged: 1, material_errors_total: 1, resolved: 1 } },
      },
    },
    pontevedra: {
      candidates: {
        "pontevedra-revised": {
          observed: { supported_claims_flagged: 1, supported_claims_total: 3, missing: ["P3"], unresolved: ["P2"] },
        },
        "pontevedra-counterfactual": {
          synthetic: { material_errors_missed: 1, material_errors_total: 1, missing: [] },
        },
      },
    },
  });
});
