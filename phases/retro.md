---
phase: RETRO
agent: delegate
thinking: high
---

## Orchestrator instruction

Launch delegate for a read-only delivery retrospective.

## Child prompt

Write a read-only retrospective for this delivery.

Task:
{{task}}

Instructions:
- Analyze implementation, verification, review, and close evidence.
- Recommend skills, prompts, scripts, or docs that would improve the next run.
- Do not edit source files.

Write the retrospective for quick human scanning:
- Outcome: one paragraph
- Blockers missed: list or none
- Non-blocking improvements: prioritized list
- Delivery-extension/process improvements: separate from repo/code improvements
- Doubts/open questions: explicit list
- Recommended next changes: concrete, small, and ordered

{{artifactGuidance}}
