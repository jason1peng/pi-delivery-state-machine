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
- Classify findings by whether they must be fixed in this delivery.
- Return FAIL if any finding should be fixed before close/MR, even if it is small or phrased as a suggestion.
- Return PASS_WITH_NON_BLOCKING_NOTES only when every note is safe to defer without hurting correctness, tests, maintainability, or reviewability of this change.
- Return PASS only when there are no meaningful findings.
- Include blockers/must-fix findings and file references when applicable.

Finding classification rules:
- Must fix now: correctness issues, missing or weak tests for changed behavior, regression risk, unmet requirement, unsafe or confusing implementation, broken validation evidence, or small obvious cleanup needed before merge.
- Non-blocking note: optional improvement that can safely be deferred and does not reduce confidence in this delivery.
- Do not label something as a suggestion if you believe it should be fixed in this delivery.

Artifact must include a short required review checklist:
- Requirements matched by code/tests: yes/no
- Test quality sufficient: yes/no/partial
- For destructive delete/cleanup/filter changes, preservation sentinel checked: yes/no/not applicable
- Must-fix findings/blockers: list or none
- Non-blocking notes safe to defer: list or none
- Verdict follows classification rules: yes/no

{{artifactGuidance}}
