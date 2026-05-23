import { FileRun } from "./types";

export interface CommentInput {
  runs: FileRun[];
  threshold: number; // 0 = no threshold
  failOnRegression: boolean;
  apiUrl: string;
}

export interface AggregateStats {
  totalTests: number;
  totalPassed: number;
  totalFailed: number;
  totalRegressed: number;
  passRate: number; // 0-100
  overallStatus: "pass" | "fail-threshold" | "fail-regression" | "soft-fail";
}

export function aggregateStats(input: CommentInput): AggregateStats {
  const totalTests = input.runs.reduce((s, r) => s + r.runResult.total_tests, 0);
  const totalPassed = input.runs.reduce((s, r) => s + r.runResult.passed, 0);
  const totalFailed = input.runs.reduce((s, r) => s + r.runResult.failed, 0);
  const totalRegressed = input.runs.reduce((s, r) => s + r.runResult.regressed, 0);
  const passRate = totalTests > 0 ? (totalPassed / totalTests) * 100 : 100;

  let overallStatus: AggregateStats["overallStatus"];
  if (input.threshold > 0 && passRate < input.threshold) {
    overallStatus = "fail-threshold";
  } else if (input.failOnRegression && totalRegressed > 0) {
    overallStatus = "fail-regression";
  } else if (totalRegressed > 0) {
    overallStatus = "soft-fail"; // regressions exist but no fail policy
  } else {
    overallStatus = "pass";
  }

  return { totalTests, totalPassed, totalFailed, totalRegressed, passRate, overallStatus };
}

export function buildPRComment(input: CommentInput): string {
  const stats = aggregateStats(input);
  const emoji = {
    pass: "🟢",
    "fail-threshold": "🔴",
    "fail-regression": "🔴",
    "soft-fail": "🟡",
  }[stats.overallStatus];

  const lines: string[] = [];
  lines.push(
    `## ${emoji} regression.guard — ${stats.totalPassed}/${stats.totalTests} tests passing (${stats.passRate.toFixed(1)}%)`
  );
  lines.push("");

  // Per-file summary table (only if multiple files)
  if (input.runs.length > 1) {
    lines.push("| File | Tests | Passed | Failed | Regressed |");
    lines.push("|------|-------|--------|--------|-----------|");
    for (const fr of input.runs) {
      lines.push(
        `| \`${fr.file}\` | ${fr.runResult.total_tests} | ${fr.runResult.passed} | ${fr.runResult.failed} | ${fr.runResult.regressed} |`
      );
    }
    lines.push("");
  }

  // Regression detail
  const allRegressions = input.runs.flatMap((fr) =>
    (fr.runResult.results?.evaluations ?? [])
      .filter((e) => e.regressed)
      .map((e) => ({ file: fr.file, eval: e }))
  );
  if (allRegressions.length > 0) {
    lines.push(
      `### ❌ ${allRegressions.length} regression${allRegressions.length === 1 ? "" : "s"}`
    );
    lines.push("");
    for (const r of allRegressions.slice(0, 10)) {
      const baselineDisp =
        r.eval.baseline_score != null ? r.eval.baseline_score.toFixed(1) : "—";
      lines.push(
        `- **\`${r.eval.name}\`** — score ${baselineDisp} → ${r.eval.score.toFixed(1)}`
      );
      if (r.eval.judgeReasoning) {
        const truncated =
          r.eval.judgeReasoning.length > 200
            ? r.eval.judgeReasoning.slice(0, 200) + "..."
            : r.eval.judgeReasoning;
        lines.push(`  > _${truncated.replace(/\n/g, " ")}_`);
      }
    }
    if (allRegressions.length > 10) {
      lines.push(`  _...and ${allRegressions.length - 10} more — see full report_`);
    }
    lines.push("");
  }

  // Footer with view link
  const primaryRun = input.runs[0];
  if (primaryRun) {
    lines.push(`[View full report ↗](${primaryRun.runResult.view_url})`);
  }

  return lines.join("\n");
}
