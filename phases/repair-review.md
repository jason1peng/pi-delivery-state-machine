---
phase: REPAIR_REVIEW
agent: worker
model: openai/gpt-5.5
---

## Orchestrator instruction

Launch subagent worker as sole writer to fix only review blockers.

## Child prompt

Fix only the review blockers as the sole writer.

Original task:
{{task}}

Pending review issue:
{{pendingIssueSummaryOrReviewArtifact}}

Instructions:
- Do not expand scope beyond the review blockers.
- Do not push or create an MR/PR.
- Run focused checks for the repair.
- Report changed files plus concise evidence.

Artifact must include a short required implementation checklist:
- Expected behavior clarified before changing production code: yes/no
- Before-fix failure captured: yes/no/partial; include the command and failing output when practical
- Tests added or updated for this change: yes/no/not needed + reason
- Focused tests passed: command + result; if not passing, explain blocker clearly
- Fast local gate run if appropriate: command + pass/fail/not run + reason
Separate missing evidence from blockers.

{{artifactGuidance}}
