import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPRComment, aggregateStats } from "../src/comment";
import { FileRun, RunStatusResponse, EvaluationItem } from "../src/types";

// ---- Fixtures ---------------------------------------------------------------

function makeRun(
  overrides: Partial<RunStatusResponse> = {},
  evals: EvaluationItem[] = []
): RunStatusResponse {
  return {
    id: "run-1",
    status: "passed",
    total_tests: 10,
    passed: 10,
    failed: 0,
    regressed: 0,
    cost_usd: 0.01,
    results: { evaluations: evals },
    error_message: null,
    github_pr_url: null,
    github_commit_sha: null,
    created_at: "2026-01-01T00:00:00Z",
    completed_at: "2026-01-01T00:00:30Z",
    view_url: "https://prompt-regression-guard.vercel.app/ci/runs/run-1",
    ...overrides,
  };
}

function makeFileRun(file: string, runOverrides?: Partial<RunStatusResponse>, evals?: EvaluationItem[]): FileRun {
  return { file, runResult: makeRun(runOverrides, evals) };
}

function makeEval(overrides: Partial<EvaluationItem> = {}): EvaluationItem {
  return {
    name: "test-case-1",
    passed: true,
    regressed: false,
    score: 9.0,
    baseline_score: 9.0,
    actualOutput: "some output",
    judgeReasoning: "looks good",
    error: null,
    ...overrides,
  };
}

// ---- Tests ------------------------------------------------------------------

test("all pass, no threshold — green emoji, no regression section", () => {
  const runs = [makeFileRun("prompts/system.txt")];
  const comment = buildPRComment({ runs, threshold: 0, failOnRegression: false, apiUrl: "" });

  assert.ok(comment.includes("🟢"), "should be green");
  assert.ok(comment.includes("10/10"), "should show 10/10");
  assert.ok(!comment.includes("### ❌"), "no regression section");
  // single file — no per-file table
  assert.ok(!comment.includes("| File |"), "no table for single file");
});

test("all pass but below threshold — red emoji, threshold fail", () => {
  const runs = [makeFileRun("prompts/system.txt")]; // 10/10 = 100%
  const stats = aggregateStats({ runs, threshold: 110, failOnRegression: false, apiUrl: "" });

  assert.equal(stats.overallStatus, "fail-threshold");

  const comment = buildPRComment({ runs, threshold: 110, failOnRegression: false, apiUrl: "" });
  assert.ok(comment.includes("🔴"));
  assert.ok(!comment.includes("### ❌"), "no regression detail section");
});

test("regression present, no threshold, no fail-on-regression — yellow emoji", () => {
  const regEval = makeEval({ name: "test-case-1", regressed: true, score: 4.0, baseline_score: 8.0, judgeReasoning: "dropped in quality" });
  const runs = [makeFileRun("prompts/q.txt", { regressed: 1 }, [regEval])];
  const comment = buildPRComment({ runs, threshold: 0, failOnRegression: false, apiUrl: "" });

  assert.ok(comment.includes("🟡"), "should be yellow");
  assert.ok(comment.includes("### ❌ 1 regression"), "regression section present");
  assert.ok(comment.includes("8.0 → 4.0"), "score arrow shown");
  assert.ok(comment.includes("dropped in quality"), "reasoning shown");
});

test("regression present + fail-on-regression true — red emoji", () => {
  const regEval = makeEval({ regressed: true, score: 3.0, baseline_score: 9.0 });
  const runs = [makeFileRun("prompts/q.txt", { regressed: 1 }, [regEval])];
  const stats = aggregateStats({ runs, threshold: 0, failOnRegression: true, apiUrl: "" });

  assert.equal(stats.overallStatus, "fail-regression");

  const comment = buildPRComment({ runs, threshold: 0, failOnRegression: true, apiUrl: "" });
  assert.ok(comment.includes("🔴"));
});

test("multiple files, mixed results — per-file table appears, aggregated stats", () => {
  const runs: FileRun[] = [
    makeFileRun("prompts/a.txt", { total_tests: 5, passed: 5, failed: 0, regressed: 0 }),
    makeFileRun("prompts/b.txt", { total_tests: 5, passed: 3, failed: 2, regressed: 0 }),
  ];
  const comment = buildPRComment({ runs, threshold: 0, failOnRegression: false, apiUrl: "" });
  const stats = aggregateStats({ runs, threshold: 0, failOnRegression: false, apiUrl: "" });

  assert.equal(stats.totalTests, 10);
  assert.equal(stats.totalPassed, 8);
  assert.ok(comment.includes("| File |"), "per-file table present");
  assert.ok(comment.includes("`prompts/a.txt`"), "file a in table");
  assert.ok(comment.includes("`prompts/b.txt`"), "file b in table");
  assert.ok(comment.includes("8/10"), "aggregated 8/10");
});

test("single regression with judgeReasoning > 200 chars — truncated with ...", () => {
  const longReasoning = "x".repeat(250);
  const regEval = makeEval({ regressed: true, score: 2.0, baseline_score: 9.0, judgeReasoning: longReasoning });
  const runs = [makeFileRun("prompts/q.txt", { regressed: 1 }, [regEval])];
  const comment = buildPRComment({ runs, threshold: 0, failOnRegression: false, apiUrl: "" });

  assert.ok(comment.includes("..."), "reasoning truncated");
  // Ensure the truncated reasoning is 200 chars + "..."
  const truncated = longReasoning.slice(0, 200) + "...";
  assert.ok(comment.includes(truncated));
});

test("11 regressions — first 10 shown + 'and 1 more' line", () => {
  const evals = Array.from({ length: 11 }, (_, i) =>
    makeEval({ name: `case-${i}`, regressed: true, score: 1.0, baseline_score: 9.0 })
  );
  const runs = [makeFileRun("prompts/q.txt", { regressed: 11 }, evals)];
  const comment = buildPRComment({ runs, threshold: 0, failOnRegression: false, apiUrl: "" });

  assert.ok(comment.includes("### ❌ 11 regressions"));
  assert.ok(comment.includes("and 1 more"), "'and 1 more' line present");
  // Should show case-0 through case-9 but not case-10
  assert.ok(comment.includes("`case-9`"), "case-9 shown");
  assert.ok(!comment.includes("`case-10`"), "case-10 not shown directly");
});

test("zero tests — passRate 100, status pass", () => {
  const runs = [makeFileRun("prompts/empty.txt", { total_tests: 0, passed: 0, failed: 0, regressed: 0 })];
  const stats = aggregateStats({ runs, threshold: 0, failOnRegression: false, apiUrl: "" });

  assert.equal(stats.passRate, 100);
  assert.equal(stats.overallStatus, "pass");
});
