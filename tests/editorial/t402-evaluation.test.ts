import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";

const script = resolve("scripts/editorial/evaluate-screening.py");
const summaryAcquire = {
  group_sha256: "ceaf292b12c9c23754b71f732cbfdea7aef9de092ede8439776b743f6103cb84",
  evidence_sha256: "2ef722122ceca453794d37f566fe979ef7773598ad747a200578d2f045650680",
  stage: "summary",
  outcome: "retrieve_full",
};
const summaryExclude = {
  group_sha256: "6e8b7f182015360063abc73162b172117febc8753f65a02c8cf7b50e6f4a1f49",
  evidence_sha256: "3eeb3f92555f5bbe7ff98036aea3edd9cb68bbcff60ca229e26fd0f8288804bd",
  stage: "summary",
  outcome: "retrieve_full",
};
const summaryHardNegative = {
  ...summaryExclude,
  group_sha256: "9b12af3efea8f8cd5cdbca262cd2ead6b0d3de96936bfe632be06468b3379250",
  evidence_sha256: "8618cd64f82a69620b24f60f1b8cf525b4b7345f45f26d7c88be4dcb685cf0ce",
};
const fullExclude = {
  group_sha256: "db88f78f66cf81c322cfb4ccadfd492716eed040603cc03a764ded59ada0a6d3",
  evidence_sha256: "db7c9c86b3bf3bacdaa94a440f86a00caf2cae7a85f69b820ab46572a086bbab",
  stage: "full",
  outcome: "editorial_pass",
};
const incidentMember = {
  group_sha256: "e1f9320614514fd1f9ca525c7c6f90068adb6a824753de1a60a0f052cca346b0",
  evidence_sha256: "ed7fa0e144e90f176126b2a38b2442dae9306b9bc1f7c503eeeb63c19e5c1987",
  stage: "full",
  outcome: "hold",
};
const deferredCase = {
  group_sha256: "8cf8934bd1c11dcf9328320e25f7899ad521d48746a2637481aca90da4767592d",
  evidence_sha256: "5c15063c6e5f8c3672f9041fcdcb7b93373a08cd7366864d74b322642d646364",
  stage: "summary",
  outcome: "exclude",
};

function run(
  results: object[],
  { split = "held_out", entrypoint = script, raw, kind = "synthetic" }:
    { split?: string; entrypoint?: string; raw?: string; kind?: string } = {},
) {
  const directory = mkdtempSync(join(tmpdir(), "dobrovinky-t402-run-"));
  try {
    const input = join(directory, "results.json");
    const document = {
      schema: "t402-screening-results-v1",
      kind,
      split,
      run_id: "contract-test",
      configuration_sha256: "0".repeat(64),
      results,
    };
    writeFileSync(input, raw ?? JSON.stringify(document));
    const result = spawnSync("python3", [entrypoint, "--split", split, input], { encoding: "utf8" });
    if (result.error) throw result.error;
    return result;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("reports separate summary and full errors with frozen held-out denominators", () => {
  const result = run([summaryAcquire, summaryExclude, summaryHardNegative, fullExclude]);
  expect(result.stderr).toBe("");
  expect(result.status).toBe(0);
  const report = JSON.parse(result.stdout);
  expect(report).toMatchObject({
    split: "held_out",
    kind: "synthetic",
    cases: { observed: 4, total: 56 },
    evaluation_groups: { complete: 4, total: 56 },
    hard_negatives: { cases: { observed: 2, total: 19 }, evaluation_groups: { complete: 2, total: 19 } },
    stages: {
      summary: {
        observed: 3, total: 41, exclusion_misses: 2,
        hard_negatives: { cases: { observed: 1, total: 4 }, outcomes: { retrieve_full: 1 } },
        by_expected: {
          retrieve_full: { total: 36, outcomes: { retrieve_full: 1, exclude: 0, hold: 0 } },
          exclude: { total: 5, outcomes: { retrieve_full: 2, exclude: 0, hold: 0 } },
        },
      },
      full: {
        observed: 1, total: 15, excluded_story_editorial_passes: 1,
        hard_negatives: { cases: { observed: 1, total: 15 }, outcomes: { editorial_pass: 1 } },
      },
    },
    headline_targets: { status: "insufficient_coverage" },
  });
  expect(report.stages.summary.missing).toHaveLength(38);
  expect(report.stages.full.missing).toHaveLength(14);
});

test("full coverage by itself cannot establish headline targets", () => {
  const empty = run([]);
  expect(empty.status, empty.stderr).toBe(0);
  type Binding = { group_sha256: string; evidence_sha256: string };
  const stages = JSON.parse(empty.stdout).stages as Record<string, { missing: Binding[] }>;
  const fabricated = Object.entries(stages).flatMap(([stage, { missing }]) => missing.map(binding => ({
    group_sha256: binding.group_sha256,
    evidence_sha256: binding.evidence_sha256,
    stage,
    outcome: "hold",
  })));
  const complete = run(fabricated);
  expect(complete.status, complete.stderr).toBe(0);
  expect(JSON.parse(complete.stdout)).toMatchObject({
    cases: { observed: 56, total: 56 },
    headline_targets: { status: "synthetic_only" },
  });
  const withoutReceipts = run([], { kind: "recorded" });
  expect(withoutReceipts.status, withoutReceipts.stderr).toBe(0);
  expect(JSON.parse(withoutReceipts.stdout)).toMatchObject({
    cases: { observed: 0, total: 56 },
    headline_targets: { status: "insufficient_coverage" },
  });
});

test("counts held components without claiming editorial exclusion or publication", () => {
  const result = run([{ ...summaryExclude, outcome: "hold" }, { ...fullExclude, outcome: "hold" }]);
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout).stages).toMatchObject({
    summary: { exclusion_misses: 0, by_expected: { exclude: { outcomes: { hold: 1, exclude: 0 } } } },
    full: {
      excluded_story_editorial_passes: 0, by_expected: { exclude: { outcomes: { hold: 1, exclude: 0 } } },
    },
  });
});

test("keeps both incident members in development and requires both to complete their group", () => {
  const result = run([incidentMember], { split: "development" });
  expect(result.status, result.stderr).toBe(0);
  const report = JSON.parse(result.stdout);
  expect(report).toMatchObject({
    cases: { observed: 1, total: 186 },
    evaluation_groups: { complete: 0, total: 185 },
    hard_negatives: { cases: { observed: 1, total: 42 }, evaluation_groups: { complete: 0, total: 41 } },
  });
  expect(report.stages.full.missing).toContainEqual({
    group_sha256: "4d3081735d5a857a235891c80157d3748e51900129e125b4561c5f71b4c8b7f9",
    evidence_sha256: "61cbe1ce12546af7ce4889043e8989434042ae01ec572cca1f1193386e26fea9",
    evaluation_group: "incident:haiti-earthquake-2010",
  });
});

test.each([
  { label: "an incident member reassigned to development", records: [incidentMember], error: "outside selected split" },
  { label: "a deferred case", records: [deferredCase], error: "outside selected split" },
  { label: "a repeated case", records: [summaryAcquire, summaryAcquire], error: "duplicate result" },
  { label: "a wrong evidence digest", records: [{ ...summaryAcquire, evidence_sha256: fullExclude.evidence_sha256 }], error: "evidence digest mismatch" },
  { label: "a wrong stage", records: [{ ...summaryAcquire, stage: "full", outcome: "hold" }], error: "stage mismatch" },
  { label: "a summary outcome that claims editorial passage", records: [{ ...summaryAcquire, outcome: "editorial_pass" }], error: "invalid stage outcome" },
  { label: "a full outcome that claims publication", records: [{ ...fullExclude, outcome: "publish" }], error: "invalid stage outcome" },
])("rejects $label without emitting a partial score", ({ records, error }) => {
  const result = run(records);
  expect(result.status).not.toBe(0);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain(error);
});

test("rejects repeated JSON keys", () => {
  const result = run([], { raw: '{"schema":"t402-screening-results-v1","split":"development","split":"held_out"}' });
  expect(result.status).not.toBe(0);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("duplicate JSON key");
});

test("ignores later increments and rejects modified accepted bytes in an archive-free checkout", () => {
  const directory = mkdtempSync(join(tmpdir(), "dobrovinky-t402-freeze-"));
  try {
    const fixtureSubdir = "fixtures/editorial-calibration";
    const scriptSubdir = "scripts/editorial";
    for (const [subdir, names] of [
      [fixtureSubdir, readdirSync(fixtureSubdir)],
      [scriptSubdir, ["evaluate-screening.py", "validate-calibration.py"]],
    ] as const) {
      mkdirSync(join(directory, subdir), { recursive: true });
      for (const name of names) copyFileSync(join(subdir, name), join(directory, subdir, name));
    }
    writeFileSync(join(directory, fixtureSubdir, "t401-increment-v13.json"), "future data");
    const entrypoint = join(directory, scriptSubdir, "evaluate-screening.py");
    const initial = run([], { entrypoint });
    expect(initial.status, initial.stderr).toBe(0);
    expect(JSON.parse(initial.stdout).cases).toEqual({ observed: 0, total: 56 });

    writeFileSync(join(directory, fixtureSubdir, "t401-increment-v12.json"), "\n", { flag: "a" });
    const changed = run([], { entrypoint });
    expect(changed.status).not.toBe(0);
    expect(changed.stdout).toBe("");
    expect(changed.stderr).toContain("t401-increment-v12.json: frozen SHA-256 mismatch");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
