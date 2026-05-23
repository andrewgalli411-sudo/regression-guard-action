export type RunStatus = "pending" | "running" | "passed" | "failed" | "errored";

export interface InlineTestCase {
  input_data: unknown;
  expected_output: unknown;
  judge_criteria?: string;
}

export interface CreateRunRequest {
  prompt_text: string;
  prompt_base?: string;
  test_suite_id?: string;
  test_cases?: InlineTestCase[];
  model?: string;
  max_tokens?: number;
  temperature?: number;
  github_pr_url?: string;
  github_commit_sha?: string;
}

export interface CreateRunResponse {
  runId: string;
  status: RunStatus;
  view_url: string;
}

export interface EvaluationItem {
  name: string;
  passed: boolean;
  regressed: boolean;
  score: number;
  baseline_score: number | null;
  actualOutput: string;
  judgeReasoning: string;
  error: string | null;
}

export interface RunStatusResponse {
  id: string;
  status: RunStatus;
  total_tests: number;
  passed: number;
  failed: number;
  regressed: number;
  cost_usd: number;
  results: { evaluations?: EvaluationItem[] } | null;
  error_message: string | null;
  github_pr_url: string | null;
  github_commit_sha: string | null;
  created_at: string;
  completed_at: string | null;
  view_url: string;
}

// One per prompt file that the action ran against
export interface FileRun {
  file: string;
  runResult: RunStatusResponse;
}
