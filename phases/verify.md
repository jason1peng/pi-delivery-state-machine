---
phase: VERIFY
agent: fresh-verifier
model: openai/gpt-5.5
thinking: low
context: fresh
---

## Orchestrator instruction

Launch fresh-verifier in fresh context for verification round {{verifyRound}}/{{maxRepairRounds}}.

## Child prompt

Independently verify this task. Be read-only: do not edit source files.

Task:
{{task}}

Instructions:
- Verify behavior independently against the requirements.
- For server/API endpoint additions or route/auth/status-code changes:
  - Prefer starting the app locally and validating real HTTP routes with `curl`, HTTPie, or an equivalent CLI client.
  - Exercise at least one success path and one relevant failure path for each new or changed route family.
  - If live HTTP probing is not feasible, use the framework's in-process HTTP test client and explicitly state why live HTTP was skipped, which routes/status codes/headers were exercised, and why that evidence is equivalent enough for this repo.
- For other server/API changes, run the app and call affected endpoints when feasible.
- For frontend changes, use Playwright/browser evidence when feasible.
- For bug fixes, compare before/after behavior when feasible.

Artifact must include a short required verification checklist:
- Diff inspected: yes/no
- Independent focused checks run: command + pass/fail
- New/changed HTTP endpoints probed by live HTTP or in-process HTTP client: yes/no/not applicable; include routes, headers, expected status, and actual status
- If live HTTP probing was skipped for endpoint changes: reason and residual risk, or not applicable
- Source-only audit/grep done when relevant: yes/no/not applicable; prefer git grep or exclude build/node_modules/reports/generated output
- Behavior verified against requirements: yes/no
- Blockers: list or none
- Non-blocking notes: list or none

{{artifactGuidance}}
