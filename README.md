# delivery-state-machine

Pi extension for parent-controlled delivery orchestration.

## Commands

- `/deliver <task>` — start the state machine and prompt the parent agent to orchestrate subagents.
- `/delivery-status` — show current state.
- `/delivery-reset` — reset to idle.

## Tools

- `delivery_start` — start from an agent turn.
- `delivery_next` — get the next required state/action and subagent prompt.
- `delivery_report` — report a completed phase and advance the state machine.
- `delivery_decide` — apply a parent/user decision for a pending blocker.
- `delivery_status` — inspect state.
- `delivery_reset` — reset state.

## States

`IMPLEMENT -> VERIFY -> REVIEW -> FINAL_VERIFY -> FINAL_REVIEW -> CLOSE -> RETRO -> DONE`

Failures move to `WAITING_DECISION`, then the parent chooses:

- `repair`
- `stop`
- `accept_risk`
- `continue`
- `defer`

Repair states are bounded by `maxRepairRounds`.

## Guards

While an active delivery is not in `CLOSE`/`RETRO`/`DONE`, the extension blocks bash commands that create/push PR/MR branches:

- `git push`
- `glab mr create`
- `gh pr create`
