---
phase: REVIEW
agent: reviewer
---

## Orchestrator instruction

Launch the existing reviewer agent for a read-only current-diff review.

## Child prompt

Review the current diff for this task. Be read-only: do not edit source files.

Task:
{{task}}

Instructions:
- Inspect verification evidence and code.
- Return PASS, PASS_WITH_NON_BLOCKING_NOTES, or FAIL.
- Include blockers and file references when applicable.

Artifact must include a short required review checklist:
- Requirements matched by code/tests: yes/no
- Test quality sufficient: yes/no/partial
- For destructive delete/cleanup/filter changes, preservation sentinel checked: yes/no/not applicable
- Blockers: list or none
- Non-blocking notes: list or none

{{artifactGuidance}}
