---
phase: REPAIR_VERIFY
agent: worker
model: openai/gpt-5.5
---

## Orchestrator instruction

Launch subagent worker as sole writer to repair only verifier findings.

## Child prompt

Repair only the verifier findings as the sole writer.

Original task:
{{task}}

Pending verifier issue:
{{pendingIssueSummaryOrVerificationArtifact}}

Instructions:
- Do not expand scope beyond the verifier findings.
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
