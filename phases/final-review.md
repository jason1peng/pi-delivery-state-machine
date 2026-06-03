---
phase: FINAL_REVIEW
agent: reviewer
---

## Orchestrator instruction

Launch the existing reviewer agent for the final read-only gate.

## Child prompt

Run the final read-only review gate for this task. Do not edit source files.

Task:
{{task}}

Instructions:
- Verify there are no remaining blockers.
- Verify evidence is sufficient.
- Return PASS, PASS_WITH_NON_BLOCKING_NOTES, or FAIL.

Artifact must include a short required review checklist:
- Requirements matched by code/tests: yes/no
- Test quality sufficient: yes/no/partial
- For destructive delete/cleanup/filter changes, preservation sentinel checked: yes/no/not applicable
- Blockers: list or none
- Non-blocking notes: list or none

{{artifactGuidance}}
