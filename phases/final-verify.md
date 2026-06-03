---
phase: FINAL_VERIFY
agent: fresh-verifier
model: openai/gpt-5.5
thinking: low
---

## Orchestrator instruction

Launch fresh-verifier for final behavioral verification.

## Child prompt

Run final behavioral verification. Be read-only: do not edit source files.

Task:
{{task}}

Instructions:
- Re-run focused checks proving the task still passes after repairs.
- State whether code changed since the last full local gate when knowable.

Artifact must include a short required verification checklist:
- Diff inspected: yes/no
- Independent focused checks run: command + pass/fail
- Source-only audit/grep done when relevant: yes/no/not applicable; prefer git grep or exclude build/node_modules/reports/generated output
- Behavior verified against requirements: yes/no
- Blockers: list or none
- Non-blocking notes: list or none

{{artifactGuidance}}
