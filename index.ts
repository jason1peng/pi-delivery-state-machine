import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

type Phase =
	| "IDLE"
	| "IMPLEMENT"
	| "VERIFY"
	| "REPAIR_VERIFY"
	| "REVIEW"
	| "REPAIR_REVIEW"
	| "FINAL_VERIFY"
	| "FINAL_REVIEW"
	| "CLOSE"
	| "RETRO"
	| "DONE"
	| "STOPPED"
	| "WAITING_DECISION";

type Verdict =
	| "PASS"
	| "PASS_WITH_NON_BLOCKING_NOTES"
	| "FAIL"
	| "INCONCLUSIVE"
	| "DONE"
	| "MR_CREATED"
	| "NO_OP";

type Decision = "repair" | "stop" | "accept_risk" | "continue" | "defer";
type IssueSource = "verify" | "review" | "final_verify" | "final_review" | "close";

interface HistoryEntry {
	timestamp: number;
	phase: Phase;
	event: string;
	verdict?: Verdict;
	decision?: Decision;
	summary?: string;
	artifact?: string;
}

interface PendingIssue {
	source: IssueSource;
	phase: Phase;
	verdict: Verdict;
	summary: string;
	artifact?: string;
	recommendedDecision?: Decision;
}

interface DeliveryState {
	active: boolean;
	task?: string;
	phase: Phase;
	verifyRound: number;
	reviewRound: number;
	maxRepairRounds: number;
	artifactDir?: string;
	lastVerificationVerdict?: Verdict;
	lastReviewVerdict?: Verdict;
	readyToClose: boolean;
	pendingIssue?: PendingIssue;
	acceptedRisks: string[];
	history: HistoryEntry[];
	updatedAt: number;
}

const START_PARAMS = Type.Object({
	task: Type.String({ description: "User task, bug, issue URL, or requirement to deliver" }),
	maxRepairRounds: Type.Optional(Type.Number({ description: "Maximum repair loops before stopping for parent decision" })),
});

const REPORT_PARAMS = Type.Object({
	phase: StringEnum([
		"IMPLEMENT",
		"VERIFY",
		"REPAIR_VERIFY",
		"REVIEW",
		"REPAIR_REVIEW",
		"FINAL_VERIFY",
		"FINAL_REVIEW",
		"CLOSE",
		"RETRO",
	] as const),
	verdict: Type.Optional(
		StringEnum(["PASS", "PASS_WITH_NON_BLOCKING_NOTES", "FAIL", "INCONCLUSIVE", "DONE", "MR_CREATED", "NO_OP"] as const),
	),
	summary: Type.String({ description: "Concise evidence-backed report from the completed state" }),
	artifact: Type.Optional(Type.String({ description: "Artifact path, MR URL, or saved output reference" })),
	recommendedDecision: Type.Optional(
		StringEnum(["repair", "stop", "accept_risk", "continue", "defer"] as const),
	),
});

const DECIDE_PARAMS = Type.Object({
	decision: StringEnum(["repair", "stop", "accept_risk", "continue", "defer"] as const),
	rationale: Type.Optional(Type.String({ description: "Why this decision is appropriate" })),
});

const EMPTY_PARAMS = Type.Object({});

const initialState = (): DeliveryState => ({
	active: false,
	phase: "IDLE",
	verifyRound: 0,
	reviewRound: 0,
	maxRepairRounds: 3,
	readyToClose: false,
	acceptedRisks: [],
	history: [],
	updatedAt: Date.now(),
});

function cloneState(state: DeliveryState): DeliveryState {
	return JSON.parse(JSON.stringify(state)) as DeliveryState;
}

function truncate(text: string | undefined, max = 500): string {
	if (!text) return "";
	return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function slugifyTask(task: string): string {
	const slug = task
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 80);
	return slug || "task";
}

function datePrefix(now = new Date()): string {
	const dd = String(now.getDate()).padStart(2, "0");
	const mm = String(now.getMonth() + 1).padStart(2, "0");
	const yyyy = String(now.getFullYear());
	return `${dd}-${mm}-${yyyy}`;
}

function createArtifactDir(_cwd: string, task: string): string {
	const root = path.join(os.homedir(), ".pi", "delivery-run");
	const baseName = `${datePrefix()}-${slugifyTask(task)}`;
	let candidate = path.join(root, baseName);
	let suffix = 2;
	while (fs.existsSync(candidate)) {
		candidate = path.join(root, `${baseName}-${suffix++}`);
	}
	fs.mkdirSync(candidate, { recursive: true });
	return candidate;
}

function artifactGuidance(state: DeliveryState): string {
	if (!state.artifactDir) return "";
	return ` User-scope artifact directory for this delivery run: ${state.artifactDir}. Parent/orchestrator should pass subagent output paths under this directory, e.g. 01-implementation.md, 02-verification.md, 03-review.md, 04-final-verification.md, 05-final-review.md, 06-close.md, 07-retro.md. Keep artifacts scan-friendly: start with verdict/result, then required checklist, blockers, non-blocking notes, and concise evidence.`;
}

const IMPLEMENTATION_CHECKLIST = `Artifact must include a short required implementation checklist:
- Behavior spec written before production edits: yes/no
- Red-state evidence captured for each touched layer: yes/no/partial, with command + failing assertion when practical
- Production changes made after/alongside tests: yes/no
- Focused tests run: command + pass/fail
- Fast local gate run if appropriate: command + pass/fail/not run + reason
Separate missing evidence from blockers.`;

const VERIFICATION_CHECKLIST = `Artifact must include a short required verification checklist:
- Diff inspected: yes/no
- Independent focused checks run: command + pass/fail
- Source-only audit/grep done when relevant: yes/no/not applicable; prefer git grep or exclude build/node_modules/reports/generated output
- Behavior verified against requirements: yes/no
- Blockers: list or none
- Non-blocking notes: list or none`;

const REVIEW_CHECKLIST = `Artifact must include a short required review checklist:
- Requirements matched by code/tests: yes/no
- Test quality sufficient: yes/no/partial
- For destructive delete/cleanup/filter changes, preservation sentinel checked: yes/no/not applicable
- Blockers: list or none
- Non-blocking notes: list or none`;

const CLOSE_READINESS_CHECKLIST = `Before close, produce a close-readiness checklist:
- Local fast verification passed after the final code change: yes/no, command + result
- Code changed after that verification: yes/no
- Smoke test handled for UI/API-visible changes: run/skipped/not applicable + reason
- Review/verification blockers unresolved: yes/no
- Worktree clean before/after commit: yes/no
- Branch pushed and MR/PR created when applicable: yes/no/link
- Remote CI status: informational only; do not wait for CI unless the user explicitly asks. If running, write "running, not waited for by design because local verification passed".`;

const RETRO_CHECKLIST = `Write the retrospective for quick human scanning:
- Outcome: one paragraph
- Blockers missed: list or none
- Non-blocking improvements: prioritized list
- Delivery-extension/process improvements: separate from repo/code improvements
- Doubts/open questions: explicit list
- Recommended next changes: concrete, small, and ordered`;

function isPass(verdict?: Verdict): boolean {
	return verdict === "PASS" || verdict === "PASS_WITH_NON_BLOCKING_NOTES" || verdict === "DONE" || verdict === "MR_CREATED";
}

function isFail(verdict?: Verdict): boolean {
	return verdict === "FAIL" || verdict === "INCONCLUSIVE";
}

function phaseLabel(state: DeliveryState): string {
	if (!state.active) return "idle";
	let label = state.phase.toLowerCase().replace(/_/g, "-");
	if (["VERIFY", "REPAIR_VERIFY", "FINAL_VERIFY"].includes(state.phase)) label += ` v${state.verifyRound}`;
	if (["REVIEW", "REPAIR_REVIEW", "FINAL_REVIEW"].includes(state.phase)) label += ` r${state.reviewRound}`;
	return label;
}

function statusText(state: DeliveryState): string {
	if (!state.active) return "Delivery: idle";
	const bits = [`Delivery: ${phaseLabel(state)}`];
	if (state.pendingIssue) bits.push(`waiting: ${state.pendingIssue.source}`);
	if (state.readyToClose) bits.push("ready-to-close");
	return bits.join(" | ");
}

function updateUi(ctx: ExtensionContext, state: DeliveryState) {
	if (!ctx.hasUI) return;
	const theme = ctx.ui.theme;
	const status = state.phase === "STOPPED"
		? theme.fg("warning", statusText(state))
		: state.phase === "DONE"
			? theme.fg("success", statusText(state))
			: theme.fg("accent", statusText(state));
	ctx.ui.setStatus("delivery-sm", status);
	if (state.active && state.phase !== "DONE" && state.phase !== "STOPPED") {
		ctx.ui.setWidget("delivery-sm", [statusText(state), truncate(state.task, 120)]);
	} else {
		ctx.ui.setWidget("delivery-sm", undefined);
	}
}

function addHistory(state: DeliveryState, entry: Omit<HistoryEntry, "timestamp">) {
	state.history.push({ timestamp: Date.now(), ...entry });
	state.updatedAt = Date.now();
}

function nextPrompt(state: DeliveryState): string {
	const task = state.task ?? "<missing task>";
	const artifacts = artifactGuidance(state);
	switch (state.phase) {
		case "IMPLEMENT":
			return `Parent/orchestrator: launch subagent worker with model openai/gpt-5.5 to implement as sole writer. Task: ${task}. Instruct the child to inspect repo instructions, make minimal code/test changes, run focused tests and relevant fast checks, not push or create MR, and report changed files plus evidence. ${IMPLEMENTATION_CHECKLIST} Do not ask the child to call delivery_report. After the child completes, parent/orchestrator calls delivery_report with phase IMPLEMENT.${artifacts}`;
		case "VERIFY":
			return `Parent/orchestrator: launch fresh-verifier with model openai/gpt-5.5 and thinking low in fresh context. Verify round ${state.verifyRound}/${state.maxRepairRounds}. Instruct the child not to edit source files and to independently verify behavior for: ${task}. For server/API changes run the app and call endpoints when feasible; for frontend use Playwright/browser evidence when feasible; for bugs compare before/after when feasible. ${VERIFICATION_CHECKLIST} Do not ask the child to call delivery_report. After the child completes, parent/orchestrator calls delivery_report with phase VERIFY and verdict PASS/FAIL/INCONCLUSIVE.${artifacts}`;
		case "REPAIR_VERIFY":
			return `Parent/orchestrator: launch subagent worker with model openai/gpt-5.5 as sole writer to repair only verifier findings. Original task: ${task}. Pending issue: ${state.pendingIssue?.summary ?? "see verification artifact"}. Instruct the child not to expand scope, not to push/MR, and to run focused checks. ${IMPLEMENTATION_CHECKLIST} Do not ask the child to call delivery_report. After the child completes, parent/orchestrator calls delivery_report with phase REPAIR_VERIFY.${artifacts}`;
		case "REVIEW":
			return `Parent/orchestrator: launch the existing reviewer agent to review the current diff. Instruct the child to be read-only, inspect verification evidence and code, and return PASS/PASS_WITH_NON_BLOCKING_NOTES/FAIL with blockers and file refs. Task: ${task}. ${REVIEW_CHECKLIST} Do not ask the child to call delivery_report. After the child completes, parent/orchestrator calls delivery_report with phase REVIEW.${artifacts}`;
		case "REPAIR_REVIEW":
			return `Parent/orchestrator: launch subagent worker with model openai/gpt-5.5 as sole writer to fix only review blockers. Original task: ${task}. Pending issue: ${state.pendingIssue?.summary ?? "see review artifact"}. Instruct the child not to expand scope, not to push/MR, and to run focused checks. ${IMPLEMENTATION_CHECKLIST} Do not ask the child to call delivery_report. After the child completes, parent/orchestrator calls delivery_report with phase REPAIR_REVIEW.${artifacts}`;
		case "FINAL_VERIFY":
			return `Parent/orchestrator: launch fresh-verifier with model openai/gpt-5.5 and thinking low for final behavioral verification. Instruct the child not to edit source files and to re-run focused checks proving the task still passes after repairs. Task: ${task}. ${VERIFICATION_CHECKLIST} Also state whether code changed since the last full local gate when knowable. Do not ask the child to call delivery_report. After the child completes, parent/orchestrator calls delivery_report with phase FINAL_VERIFY.${artifacts}`;
		case "FINAL_REVIEW":
			return `Parent/orchestrator: launch the existing reviewer agent for final read-only gate. Instruct the child to verify there are no remaining blockers and evidence is sufficient. Task: ${task}. ${REVIEW_CHECKLIST} Do not ask the child to call delivery_report. After the child completes, parent/orchestrator calls delivery_report with phase FINAL_REVIEW.${artifacts}`;
		case "CLOSE":
			return `Parent/orchestrator: launch gitlab-mr-create with thinking low only if final verification passed and final review has no blockers. Instruct the child to inspect repo instructions, run fast CI-equivalent local verification for changed areas after the final code change, commit, push, create MR when applicable, and report MR link/checks. For non-repo or no-diff tasks, instruct the child to close without push/MR. Remote CI does not need to finish before close unless the user explicitly asks. Task: ${task}. ${CLOSE_READINESS_CHECKLIST} Do not ask the child to call delivery_report. After the child completes, parent/orchestrator calls delivery_report with phase CLOSE.${artifacts}`;
		case "RETRO":
			return `Parent/orchestrator: launch delegate with thinking high for a read-only retrospective. Instruct the child to analyze implementation, verification, review, close evidence, and recommend skills/prompts/scripts/docs to improve next run. Task: ${task}. ${RETRO_CHECKLIST} Do not ask the child to call delivery_report. After the child completes, parent/orchestrator calls delivery_report with phase RETRO.${artifacts}`;
		case "WAITING_DECISION":
			return `Ask the user/parent for a decision on pending ${state.pendingIssue?.source} issue: repair / stop / accept_risk / defer / continue. Then call delivery_decide.`;
		case "DONE":
			return "Delivery state machine is complete.";
		case "STOPPED":
			return "Delivery state machine is stopped. Do not continue unless the user starts/resets it.";
		default:
			return "No active delivery. Use /deliver <task> or delivery_start.";
	}
}

function nextAction(state: DeliveryState) {
	const phaseToAgent: Partial<Record<Phase, string>> = {
		IMPLEMENT: "worker",
		VERIFY: "fresh-verifier",
		REPAIR_VERIFY: "worker",
		REVIEW: "reviewer",
		REPAIR_REVIEW: "worker",
		FINAL_VERIFY: "fresh-verifier",
		FINAL_REVIEW: "reviewer",
		CLOSE: "gitlab-mr-create",
		RETRO: "delegate",
	};
	return {
		phase: state.phase,
		agent: phaseToAgent[state.phase],
		prompt: nextPrompt(state),
	};
}

function transitionAfterReport(state: DeliveryState, params: { phase: Phase; verdict?: Verdict; summary: string; artifact?: string; recommendedDecision?: Decision }) {
	addHistory(state, {
		phase: params.phase,
		event: "report",
		verdict: params.verdict,
		summary: truncate(params.summary),
		artifact: params.artifact,
	});

	if (params.phase === "IMPLEMENT") {
		state.phase = "VERIFY";
		state.verifyRound = Math.max(1, state.verifyRound || 1);
		return;
	}

	if (params.phase === "VERIFY") {
		state.lastVerificationVerdict = params.verdict;
		if (isPass(params.verdict)) {
			state.pendingIssue = undefined;
			state.phase = "REVIEW";
			state.reviewRound = Math.max(1, state.reviewRound || 1);
			return;
		}
		state.pendingIssue = {
			source: "verify",
			phase: "VERIFY",
			verdict: params.verdict ?? "INCONCLUSIVE",
			summary: params.summary,
			artifact: params.artifact,
			recommendedDecision: params.recommendedDecision ?? (state.verifyRound < state.maxRepairRounds ? "repair" : "stop"),
		};
		state.phase = "WAITING_DECISION";
		return;
	}

	if (params.phase === "REPAIR_VERIFY") {
		state.pendingIssue = undefined;
		state.verifyRound += 1;
		state.phase = "VERIFY";
		return;
	}

	if (params.phase === "REVIEW") {
		state.lastReviewVerdict = params.verdict;
		if (isPass(params.verdict)) {
			state.pendingIssue = undefined;
			state.phase = "FINAL_VERIFY";
			return;
		}
		state.pendingIssue = {
			source: "review",
			phase: "REVIEW",
			verdict: params.verdict ?? "FAIL",
			summary: params.summary,
			artifact: params.artifact,
			recommendedDecision: params.recommendedDecision ?? (state.reviewRound < state.maxRepairRounds ? "repair" : "stop"),
		};
		state.phase = "WAITING_DECISION";
		return;
	}

	if (params.phase === "REPAIR_REVIEW") {
		state.pendingIssue = undefined;
		state.reviewRound += 1;
		state.phase = "FINAL_VERIFY";
		return;
	}

	if (params.phase === "FINAL_VERIFY") {
		state.lastVerificationVerdict = params.verdict;
		if (isPass(params.verdict)) {
			state.pendingIssue = undefined;
			state.phase = "FINAL_REVIEW";
			return;
		}
		state.pendingIssue = {
			source: "final_verify",
			phase: "FINAL_VERIFY",
			verdict: params.verdict ?? "INCONCLUSIVE",
			summary: params.summary,
			artifact: params.artifact,
			recommendedDecision: params.recommendedDecision ?? (state.verifyRound < state.maxRepairRounds ? "repair" : "stop"),
		};
		state.phase = "WAITING_DECISION";
		return;
	}

	if (params.phase === "FINAL_REVIEW") {
		state.lastReviewVerdict = params.verdict;
		if (isPass(params.verdict)) {
			state.pendingIssue = undefined;
			state.readyToClose = true;
			state.phase = "CLOSE";
			return;
		}
		state.pendingIssue = {
			source: "final_review",
			phase: "FINAL_REVIEW",
			verdict: params.verdict ?? "FAIL",
			summary: params.summary,
			artifact: params.artifact,
			recommendedDecision: params.recommendedDecision ?? (state.reviewRound < state.maxRepairRounds ? "repair" : "stop"),
		};
		state.phase = "WAITING_DECISION";
		return;
	}

	if (params.phase === "CLOSE") {
		if (params.verdict === "MR_CREATED" || params.verdict === "DONE" || params.verdict === "PASS") {
			state.phase = "RETRO";
			return;
		}
		state.pendingIssue = {
			source: "close",
			phase: "CLOSE",
			verdict: params.verdict ?? "FAIL",
			summary: params.summary,
			artifact: params.artifact,
			recommendedDecision: params.recommendedDecision ?? "stop",
		};
		state.phase = "WAITING_DECISION";
		return;
	}

	if (params.phase === "RETRO") {
		state.phase = "DONE";
		state.active = false;
		return;
	}
}

function applyDecision(state: DeliveryState, decision: Decision, rationale?: string) {
	const pending = state.pendingIssue;
	addHistory(state, {
		phase: state.phase,
		event: "decision",
		decision,
		summary: rationale ?? pending?.summary,
		artifact: pending?.artifact,
	});

	if (!pending) {
		if (decision === "stop") {
			state.phase = "STOPPED";
			state.active = false;
		}
		return;
	}

	if (decision === "stop" || decision === "defer") {
		state.phase = "STOPPED";
		state.active = false;
		return;
	}

	if (decision === "accept_risk") {
		state.acceptedRisks.push(`${pending.source}: ${truncate(pending.summary, 240)}`);
		state.pendingIssue = undefined;
		if (pending.source === "verify") state.phase = "REVIEW";
		else if (pending.source === "review") state.phase = "FINAL_VERIFY";
		else if (pending.source === "final_verify") state.phase = "FINAL_REVIEW";
		else if (pending.source === "final_review") {
			state.readyToClose = true;
			state.phase = "CLOSE";
		} else state.phase = "STOPPED";
		return;
	}

	if (decision === "continue") {
		state.pendingIssue = undefined;
		if (pending.source === "verify") state.phase = "REVIEW";
		else if (pending.source === "review") state.phase = "FINAL_VERIFY";
		else if (pending.source === "final_verify") state.phase = "FINAL_REVIEW";
		else if (pending.source === "final_review") {
			state.readyToClose = true;
			state.phase = "CLOSE";
		} else state.phase = "RETRO";
		return;
	}

	// repair
	state.pendingIssue = pending;
	if (pending.source === "verify" || pending.source === "final_verify") {
		if (state.verifyRound >= state.maxRepairRounds) {
			state.phase = "STOPPED";
			state.active = false;
			addHistory(state, { phase: "STOPPED", event: "max_verify_rounds", summary: `Reached ${state.maxRepairRounds} verify repair rounds` });
			return;
		}
		state.phase = "REPAIR_VERIFY";
		return;
	}
	if (pending.source === "review" || pending.source === "final_review") {
		if (state.reviewRound >= state.maxRepairRounds) {
			state.phase = "STOPPED";
			state.active = false;
			addHistory(state, { phase: "STOPPED", event: "max_review_rounds", summary: `Reached ${state.maxRepairRounds} review repair rounds` });
			return;
		}
		state.phase = "REPAIR_REVIEW";
		return;
	}
	state.phase = "STOPPED";
	state.active = false;
}

function formatState(state: DeliveryState): string {
	const lines = [
		statusText(state),
		`task: ${state.task ?? "<none>"}`,
		`rounds: verify ${state.verifyRound}/${state.maxRepairRounds}, review ${state.reviewRound}/${state.maxRepairRounds}`,
		`readyToClose: ${state.readyToClose}`,
	];
	if (state.artifactDir) lines.push(`artifactDir: ${state.artifactDir}`);
	if (state.pendingIssue) {
		lines.push(`pending ${state.pendingIssue.source}: ${state.pendingIssue.verdict}`);
		lines.push(`pending summary: ${truncate(state.pendingIssue.summary, 300)}`);
		lines.push(`recommended: ${state.pendingIssue.recommendedDecision ?? "<none>"}`);
	}
	if (state.acceptedRisks.length) lines.push(`accepted risks: ${state.acceptedRisks.length}`);
	lines.push(`next: ${nextPrompt(state)}`);
	return lines.join("\n");
}

function isDangerousCloseCommand(command: string): boolean {
	const normalized = command.replace(/\\\s+/g, " ").trim();
	return (
		/(^|[;&|]\s*)git\s+push(\s|$)/.test(normalized) ||
		/(^|[;&|]\s*)glab\s+mr\s+create(\s|$)/.test(normalized) ||
		/(^|[;&|]\s*)gh\s+pr\s+create(\s|$)/.test(normalized)
	);
}

export default function deliveryStateMachine(pi: ExtensionAPI) {
	let state: DeliveryState = initialState();

	function persist() {
		pi.appendEntry("delivery-state-machine", cloneState(state));
	}

	function reconstruct(ctx: ExtensionContext) {
		state = initialState();
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type === "custom" && entry.customType === "delivery-state-machine") {
				state = { ...initialState(), ...(entry.data as DeliveryState) };
			}
			if (entry.type === "message" && entry.message.role === "toolResult") {
				const toolName = entry.message.toolName;
				if (toolName?.startsWith("delivery_")) {
					const details = entry.message.details as { state?: DeliveryState } | undefined;
					if (details?.state) state = { ...initialState(), ...details.state };
				}
			}
		}
		updateUi(ctx, state);
	}

	pi.on("session_start", async (_event, ctx) => reconstruct(ctx));
	pi.on("session_tree", async (_event, ctx) => reconstruct(ctx));

	pi.on("tool_call", async (event, _ctx) => {
		if (event.toolName !== "bash") return;
		const input = event.input as { command?: string } | undefined;
		const command = input?.command ?? "";
		if (!state.active || state.readyToClose || state.phase === "CLOSE" || state.phase === "RETRO" || state.phase === "DONE") return;
		if (!isDangerousCloseCommand(command)) return;
		return {
			block: true,
			reason: `delivery-state-machine blocked push/MR command while phase=${state.phase}. Run delivery_next and reach CLOSE with readyToClose=true first.`,
		};
	});

	pi.registerCommand("deliver", {
		description: "Start the delivery state machine: /deliver <task>",
		handler: async (args, ctx) => {
			const task = args.trim();
			if (!task) {
				ctx.ui.notify("Usage: /deliver <task / issue / bug>", "warning");
				return;
			}
			state = initialState();
			state.active = true;
			state.task = task;
			state.artifactDir = createArtifactDir(ctx.cwd, task);
			state.phase = "IMPLEMENT";
			state.verifyRound = 1;
			state.reviewRound = 1;
			addHistory(state, { phase: "IMPLEMENT", event: "start", summary: truncate(task) });
			persist();
			updateUi(ctx, state);
			pi.setSessionName(`deliver: ${truncate(task, 50)}`);
			pi.sendUserMessage(`Run the delivery state machine for this task:\n\n${task}\n\nUser-scope artifact directory for this run: ${state.artifactDir}\n\nUse the delivery_* tools as the source of truth. Start by calling delivery_status, then delivery_next. For each returned phase, launch the requested subagent with the prompt from delivery_next and save phase artifacts under the artifact directory. After each child finishes, call delivery_report with its verdict, evidence summary, and artifact reference. If delivery_next says WAITING_DECISION, ask me for a decision or use delivery_decide only when I already gave one. Do not push or create an MR until delivery_next reaches CLOSE.`);
		},
	});

	pi.registerCommand("delivery-status", {
		description: "Show delivery state machine status",
		handler: async (_args, ctx) => {
			reconstruct(ctx);
			ctx.ui.notify(formatState(state), "info");
		},
	});

	pi.registerCommand("delivery-reset", {
		description: "Reset delivery state machine",
		handler: async (_args, ctx) => {
			state = initialState();
			persist();
			updateUi(ctx, state);
			ctx.ui.notify("Delivery state reset", "info");
		},
	});

	pi.registerTool({
		name: "delivery_start",
		label: "Delivery Start",
		description: "Start the delivery state machine for a task.",
		promptSnippet: "Start a controlled implement-verify-review-close-retro delivery workflow",
		promptGuidelines: [
			"Use delivery_start when the user asks to deliver a task through the state-machine workflow.",
			"After delivery_start, use delivery_next before launching each subagent and delivery_report after each subagent returns.",
		],
		parameters: START_PARAMS,
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			state = initialState();
			state.active = true;
			state.task = params.task;
			state.artifactDir = createArtifactDir(ctx.cwd, params.task);
			state.maxRepairRounds = params.maxRepairRounds ?? 3;
			state.phase = "IMPLEMENT";
			state.verifyRound = 1;
			state.reviewRound = 1;
			addHistory(state, { phase: "IMPLEMENT", event: "start", summary: truncate(params.task) });
			persist();
			updateUi(ctx, state);
			return { content: [{ type: "text", text: formatState(state) }], details: { state: cloneState(state), next: nextAction(state) } };
		},
	});

	pi.registerTool({
		name: "delivery_next",
		label: "Delivery Next",
		description: "Get the next state-machine action and exact orchestration instruction.",
		promptSnippet: "Return the next required delivery state-machine action",
		promptGuidelines: [
			"Use delivery_next before launching any delivery workflow subagent.",
			"Follow delivery_next exactly; do not skip verification/review/close gates.",
		],
		parameters: EMPTY_PARAMS,
		async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
			updateUi(ctx, state);
			return { content: [{ type: "text", text: formatState(state) }], details: { state: cloneState(state), next: nextAction(state) } };
		},
	});

	pi.registerTool({
		name: "delivery_report",
		label: "Delivery Report",
		description: "Report completion of the current delivery phase and advance the state machine.",
		promptSnippet: "Advance delivery workflow after a subagent result",
		promptGuidelines: [
			"Use delivery_report immediately after each delivery subagent finishes, with verdict and evidence summary.",
			"For verification and review failures, delivery_report moves to WAITING_DECISION; ask the user/parent before repair when required.",
		],
		parameters: REPORT_PARAMS,
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			if (!state.active && state.phase !== "RETRO") {
				return { content: [{ type: "text", text: "No active delivery. Use delivery_start or /deliver first." }], details: { state: cloneState(state) } };
			}
			transitionAfterReport(state, params as { phase: Phase; verdict?: Verdict; summary: string; artifact?: string; recommendedDecision?: Decision });
			persist();
			updateUi(ctx, state);
			return { content: [{ type: "text", text: formatState(state) }], details: { state: cloneState(state), next: nextAction(state) } };
		},
	});

	pi.registerTool({
		name: "delivery_decide",
		label: "Delivery Decide",
		description: "Apply a parent/user decision for a pending verification/review/close issue.",
		promptSnippet: "Record parent decision for pending delivery issue",
		promptGuidelines: [
			"Use delivery_decide only after the parent/user has decided how to handle a pending delivery issue.",
			"Do not choose accept_risk yourself for blockers; require explicit user/parent approval.",
		],
		parameters: DECIDE_PARAMS,
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			applyDecision(state, params.decision as Decision, params.rationale);
			persist();
			updateUi(ctx, state);
			return { content: [{ type: "text", text: formatState(state) }], details: { state: cloneState(state), next: nextAction(state) } };
		},
	});

	pi.registerTool({
		name: "delivery_status",
		label: "Delivery Status",
		description: "Show current delivery state-machine status.",
		promptSnippet: "Inspect current delivery workflow state",
		promptGuidelines: ["Use delivery_status when resuming or checking a delivery workflow."],
		parameters: EMPTY_PARAMS,
		async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
			updateUi(ctx, state);
			return { content: [{ type: "text", text: formatState(state) }], details: { state: cloneState(state), next: nextAction(state) } };
		},
	});

	pi.registerTool({
		name: "delivery_reset",
		label: "Delivery Reset",
		description: "Reset the delivery state machine to idle.",
		parameters: EMPTY_PARAMS,
		async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
			state = initialState();
			persist();
			updateUi(ctx, state);
			return { content: [{ type: "text", text: "Delivery state reset." }], details: { state: cloneState(state) } };
		},
	});
}
