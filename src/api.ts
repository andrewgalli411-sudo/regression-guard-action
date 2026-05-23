import { CreateRunRequest, CreateRunResponse, RunStatusResponse } from "./types";

export async function createRun(
  apiUrl: string,
  apiKey: string,
  body: CreateRunRequest
): Promise<CreateRunResponse> {
  const r = await fetch(`${apiUrl}/api/ci/run`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const text = await r.text();
    throw new Error(`createRun ${r.status}: ${text.slice(0, 500)}`);
  }
  return r.json() as Promise<CreateRunResponse>;
}

export async function getRun(
  apiUrl: string,
  apiKey: string,
  runId: string
): Promise<RunStatusResponse> {
  const r = await fetch(`${apiUrl}/api/ci/runs/${runId}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!r.ok) {
    const text = await r.text();
    throw new Error(`getRun ${r.status}: ${text.slice(0, 500)}`);
  }
  return r.json() as Promise<RunStatusResponse>;
}

export async function pollRun(
  apiUrl: string,
  apiKey: string,
  runId: string,
  timeoutMs: number
): Promise<RunStatusResponse> {
  const start = Date.now();
  let lastResult: RunStatusResponse | null = null;
  while (Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 3000));
    lastResult = await getRun(apiUrl, apiKey, runId);
    if (lastResult.status !== "pending" && lastResult.status !== "running") {
      return lastResult;
    }
  }
  throw new Error(
    `Run ${runId} did not complete within ${timeoutMs / 1000}s (last status: ${lastResult?.status})`
  );
}
