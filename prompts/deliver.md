Run the delivery state machine for this task:

{{task}}

User-scope artifact directory for this run: {{artifactDir}}

Use the `delivery_*` tools as source of truth to determine the current phase and next action. Do not rely on memory or skip ahead.

Start by calling `delivery_status`, then `delivery_next`.

Before implementation, unless this is the same task or an amended requirement, ensure repo work happens in a dedicated git worktree created from latest `main`. If this is non-git/non-repo work, record why the policy is not applicable.

For each returned phase:
- Launch the requested subagent using `details.next.agent/model/thinking/context`.
- Pass only `details.next.childPrompt` to the child. `details.next.prompt` mirrors the same value for compatibility.
- Save phase artifacts under the artifact directory.
- After each child finishes, call `delivery_report` with its verdict, evidence summary, and artifact reference.

For `VERIFY`/`REVIEW` failures still within the original task or accepted plan, call `delivery_report` with `recommendedDecision=repair` so the state machine routes back to `IMPLEMENT` automatically.

For review results, do not blindly trust the verdict label if the evidence contradicts it. If the reviewer returns `PASS` or `PASS_WITH_NON_BLOCKING_NOTES` but includes findings that should be fixed in this delivery, report `REVIEW` as `FAIL` with `recommendedDecision=repair`.

Ask me only when repair would change scope, conflict with the plan, require product judgment, exceed max rounds, or need `accept_risk`, `stop`, or `defer`.

If `delivery_next` says `WAITING_DECISION`, ask me for a decision or use `delivery_decide` only when I already gave one.

Do not push or create an MR until `delivery_next` reaches `CLOSE`.
