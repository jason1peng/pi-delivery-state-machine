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
- For server/API changes, run the app and call endpoints when feasible.
- For frontend changes, use Playwright/browser evidence when feasible.
- For bug fixes, compare before/after behavior when feasible.

Artifact must include a short required verification checklist:
- Diff inspected: yes/no
- Independent focused checks run: command + pass/fail
- Source-only audit/grep done when relevant: yes/no/not applicable; prefer git grep or exclude build/node_modules/reports/generated output
- Behavior verified against requirements: yes/no
- Blockers: list or none
- Non-blocking notes: list or none

{{artifactGuidance}}
