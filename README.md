# regression.guard GitHub Action

Catch LLM prompt regressions before they merge to main. Runs your test suite
against changed prompt files in a PR and posts a structured comment with
pass/fail breakdown.

![CI badge — green when prompts pass](https://img.shields.io/badge/regression.guard-passing-2EA043)

## Quick start

### 1. Sign up + create a test suite

- Sign up free at https://prompt-regression-guard.vercel.app
- Create a project and add at least one prompt + test case
- Note the test suite ID (visible in the dashboard URL)

### 2. Create an API key

Go to **Settings → API Keys** → **+ new API key** → copy the raw key once.

### 3. Add to your repo

Add `REGRESSION_GUARD_KEY` as a repo secret:
- Repo Settings → Secrets and variables → Actions → New repository secret

Create `.github/workflows/prompt-regression.yml`:

```yaml
name: Prompt regression check

on:
  pull_request:
    paths:
      - 'prompts/**'   # adjust to your prompt file location

jobs:
  check:
    runs-on: ubuntu-latest
    permissions:
      pull-requests: write    # required to comment on PRs
      contents: read
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0      # required for git diff against base branch
      - uses: regression-guard/action@v1
        with:
          api-key: ${{ secrets.REGRESSION_GUARD_KEY }}
          prompts: 'prompts/**/*.txt'
          test-suite-id: 'cmpYOURID'    # from regression.guard dashboard
          threshold: 90                  # fail if pass rate < 90%
          fail-on-regression: 'true'     # fail on any regression
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

## Inputs

| Input | Required | Default | Description |
|-------|----------|---------|-------------|
| `api-key` | Yes | — | Your regression.guard API key |
| `prompts` | Yes | — | Glob for prompt files (e.g. `prompts/**/*.txt`) |
| `test-suite-id` | Either this or `test-cases` | — | Suite ID from dashboard |
| `test-cases` | Either this or `test-suite-id` | — | Inline test cases (JSON array) |
| `threshold` | No | `0` | Fail if pass rate < threshold (0 = disabled) |
| `fail-on-regression` | No | `false` | Fail if any regression detected |
| `api-url` | No | prod URL | Override for self-hosted regression.guard |
| `poll-timeout-seconds` | No | `600` | Max wait per CI run |

## Outputs

| Output | Description |
|--------|-------------|
| `run-id` | The regression.guard run ID (first run) |
| `pass-rate` | Aggregate pass rate percentage (0-100) |
| `view-url` | Direct link to the run report |
| `regressed-count` | Total regressions across all prompt files |

## What it looks like in a PR

> ## 🟢 regression.guard — 9/10 tests passing (90.0%)
>
> ### ❌ 1 regression
> - **`trivial SELECT query`** — score 8.0 → 4.0
>   > _Output became verbose; missing conciseness constraint._
>
> [View full report ↗](https://prompt-regression-guard.vercel.app/ci/runs/cmpxyz)

## How it works

1. Detects changed prompt files via `git diff` against the PR base branch
2. For each changed prompt, POSTs to regression.guard API with the new prompt
   text + PR context
3. Polls until the eval completes (~30s per prompt for typical suites)
4. Aggregates results, posts a structured PR comment, and exits with status code
   based on `threshold` and `fail-on-regression` settings

## Pricing

- **Free**: all public repos, 100 runs/month for private repos
- **Pro** ($49/mo): unlimited runs, all private repos
- **Team** ($199/mo): multi-user, SSO, audit log

Sign up at https://prompt-regression-guard.vercel.app

## License

MIT — see LICENSE

## Issues / Feedback

Report bugs or feature requests at https://github.com/regression-guard/action/issues
