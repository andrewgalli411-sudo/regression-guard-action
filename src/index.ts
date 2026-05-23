import * as core from "@actions/core";
import * as github from "@actions/github";
import { readFileSync, existsSync } from "fs";
import { execSync } from "child_process";
import { glob } from "glob";
import { createRun, pollRun } from "./api";
import { buildPRComment, aggregateStats } from "./comment";
import { FileRun, InlineTestCase } from "./types";

async function run(): Promise<void> {
  try {
    const apiKey = core.getInput("api-key", { required: true });
    const promptsGlob = core.getInput("prompts", { required: true });
    const testSuiteId = core.getInput("test-suite-id") || undefined;
    const testCasesJson = core.getInput("test-cases") || undefined;
    const threshold = parseFloat(core.getInput("threshold") || "0");
    const failOnRegression = core.getInput("fail-on-regression") === "true";
    const apiUrl =
      core.getInput("api-url") || "https://prompt-regression-guard.vercel.app";
    const pollTimeoutSeconds = parseInt(
      core.getInput("poll-timeout-seconds") || "600",
      10
    );

    // Validate input combinations
    if (!testSuiteId && !testCasesJson) {
      throw new Error("Either 'test-suite-id' or 'test-cases' must be provided");
    }
    if (testSuiteId && testCasesJson) {
      throw new Error(
        "Provide only one of 'test-suite-id' or 'test-cases', not both"
      );
    }

    let inlineTestCases: InlineTestCase[] | undefined;
    if (testCasesJson) {
      try {
        inlineTestCases = JSON.parse(testCasesJson);
        if (!Array.isArray(inlineTestCases) || inlineTestCases.length === 0) {
          throw new Error("test-cases must be a non-empty JSON array");
        }
      } catch (e) {
        throw new Error(
          `Failed to parse test-cases JSON: ${(e as Error).message}`
        );
      }
    }

    const ctx = github.context;
    const isPR = !!ctx.payload.pull_request;
    const baseRef = ctx.payload.pull_request?.base?.sha as string | undefined;
    const headRef =
      (ctx.payload.pull_request?.head?.sha as string | undefined) ?? ctx.sha;

    // Find which prompt files changed (in PR context) or all matching (non-PR)
    const allMatching = await glob(promptsGlob, { nodir: true });
    let changedFiles: string[] = allMatching;
    if (isPR && baseRef) {
      try {
        const diffOutput = execSync(
          `git diff --name-only ${baseRef}...${headRef}`
        )
          .toString()
          .trim();
        const changedSet = new Set(diffOutput.split("\n").filter(Boolean));
        changedFiles = allMatching.filter((f) => changedSet.has(f));
      } catch (_e) {
        core.warning(
          `Could not compute git diff (likely missing 'fetch-depth: 0' on actions/checkout). Falling back to all prompt files.`
        );
      }
    }

    if (changedFiles.length === 0) {
      core.info("No prompt files changed in this PR — skipping evaluation.");
      core.setOutput("pass-rate", "100");
      core.setOutput("regressed-count", "0");
      return;
    }

    core.info(`Running CI for ${changedFiles.length} changed prompt file(s):`);
    changedFiles.forEach((f) => core.info(`  - ${f}`));

    // Run each prompt file
    const runs: FileRun[] = [];
    for (const file of changedFiles) {
      if (!existsSync(file)) {
        core.warning(`Prompt file not found at HEAD: ${file} — skipping`);
        continue;
      }
      const promptText = readFileSync(file, "utf8");

      let promptBase: string | undefined;
      if (isPR && baseRef) {
        try {
          promptBase = execSync(`git show ${baseRef}:${file}`).toString();
        } catch {
          // file is new on this branch — no baseline
        }
      }

      core.info(`→ POST /api/ci/run for ${file}`);
      const created = await createRun(apiUrl, apiKey, {
        prompt_text: promptText,
        prompt_base: promptBase,
        test_suite_id: testSuiteId,
        test_cases: inlineTestCases,
        github_pr_url: ctx.payload.pull_request?.html_url as string | undefined,
        github_commit_sha: headRef,
      });
      core.info(`  runId: ${created.runId} → ${created.view_url}`);

      const result = await pollRun(
        apiUrl,
        apiKey,
        created.runId,
        pollTimeoutSeconds * 1000
      );
      core.info(
        `  ${result.status} — ${result.passed}/${result.total_tests} passed, ${result.regressed} regressed`
      );
      runs.push({ file, runResult: result });
    }

    // Aggregate + outputs
    const stats = aggregateStats({ runs, threshold, failOnRegression, apiUrl });
    core.setOutput("run-id", runs[0]?.runResult.id ?? "");
    core.setOutput("pass-rate", stats.passRate.toFixed(1));
    core.setOutput("view-url", runs[0]?.runResult.view_url ?? "");
    core.setOutput("regressed-count", String(stats.totalRegressed));

    // PR comment (only in PR context)
    if (isPR && process.env.GITHUB_TOKEN) {
      try {
        const octokit = github.getOctokit(process.env.GITHUB_TOKEN);
        const body = buildPRComment({ runs, threshold, failOnRegression, apiUrl });
        await octokit.rest.issues.createComment({
          ...ctx.repo,
          issue_number: ctx.payload.pull_request!.number as number,
          body,
        });
        core.info("Posted PR comment");
      } catch (e) {
        core.warning(`Failed to post PR comment: ${(e as Error).message}`);
      }
    } else if (isPR) {
      core.warning(
        "GITHUB_TOKEN not available (set env: GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}) — skipping PR comment"
      );
    }

    // Decide pass/fail
    if (stats.overallStatus === "fail-threshold") {
      core.setFailed(
        `Pass rate ${stats.passRate.toFixed(1)}% is below threshold ${threshold}%`
      );
      return;
    }
    if (stats.overallStatus === "fail-regression") {
      core.setFailed(
        `${stats.totalRegressed} regression(s) detected (fail-on-regression: true)`
      );
      return;
    }
    core.info(
      `✓ ${stats.totalPassed}/${stats.totalTests} tests passing (${stats.passRate.toFixed(1)}%)`
    );
  } catch (err) {
    core.setFailed((err as Error).message || "Unknown error");
  }
}

run();
