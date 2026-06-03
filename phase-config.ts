import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

export type RunnablePhase =
	| "IMPLEMENT"
	| "VERIFY"
	| "REPAIR_VERIFY"
	| "REVIEW"
	| "REPAIR_REVIEW"
	| "FINAL_VERIFY"
	| "FINAL_REVIEW"
	| "CLOSE"
	| "RETRO";

export interface PhasePromptContext {
	task: string;
	artifactGuidance: string;
	verifyRound: number;
	maxRepairRounds: number;
	pendingIssueSummary?: string;
	pendingIssueSummaryOrVerificationArtifact: string;
	pendingIssueSummaryOrReviewArtifact: string;
}

export interface PhaseConfig {
	agent: string;
	model?: string;
	thinking?: "low" | "medium" | "high";
	context?: "fresh" | "fork";
	orchestratorInstruction: (context: PhasePromptContext) => string;
	childPrompt: (context: PhasePromptContext) => string;
}

interface RawPhaseConfig {
	agent: string;
	model?: string;
	thinking?: "low" | "medium" | "high";
	context?: "fresh" | "fork";
	orchestratorInstruction: string;
	childPrompt: string;
}

const PHASE_FILES: Record<RunnablePhase, string> = {
	IMPLEMENT: "implement.md",
	VERIFY: "verify.md",
	REPAIR_VERIFY: "repair-verify.md",
	REVIEW: "review.md",
	REPAIR_REVIEW: "repair-review.md",
	FINAL_VERIFY: "final-verify.md",
	FINAL_REVIEW: "final-review.md",
	CLOSE: "close.md",
	RETRO: "retro.md",
};

const VALID_THINKING = new Set(["low", "medium", "high"]);
const VALID_CONTEXT = new Set(["fresh", "fork"]);

function phasesDir(): string {
	return path.join(path.dirname(fileURLToPath(import.meta.url)), "phases");
}

function parseFrontmatter(markdown: string, filename: string): { data: Record<string, string>; body: string } {
	if (!markdown.startsWith("---\n")) return { data: {}, body: markdown };
	const end = markdown.indexOf("\n---", 4);
	if (end === -1) throw new Error(`Phase config ${filename} has unterminated frontmatter.`);
	const frontmatter = markdown.slice(4, end);
	const body = markdown.slice(end + "\n---".length).replace(/^\r?\n/, "");
	const data: Record<string, string> = {};
	for (const line of frontmatter.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		const separator = trimmed.indexOf(":");
		if (separator === -1) throw new Error(`Phase config ${filename} has invalid frontmatter line: ${line}`);
		const key = trimmed.slice(0, separator).trim();
		const value = trimmed.slice(separator + 1).trim().replace(/^['"]|['"]$/g, "");
		data[key] = value;
	}
	return { data, body };
}

function section(markdown: string, heading: string, filename: string): string {
	const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const match = new RegExp(`^##\\s+${escaped}\\s*$`, "im").exec(markdown);
	if (!match) throw new Error(`Phase config ${filename} is missing section: ## ${heading}`);
	const tail = markdown.slice(match.index + match[0].length);
	const nextHeading = tail.search(/^##\s+/m);
	return tail.slice(0, nextHeading === -1 ? undefined : nextHeading).trim();
}

function render(template: string, context: PhasePromptContext): string {
	const values = context as unknown as Record<string, string | number | undefined>;
	return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => String(values[key] ?? ""));
}

function readRawPhaseConfig(phase: RunnablePhase, filename: string): RawPhaseConfig {
	const filePath = path.join(phasesDir(), filename);
	const markdown = fs.readFileSync(filePath, "utf8");
	const { data, body } = parseFrontmatter(markdown, filename);
	if (data.phase && data.phase !== phase) throw new Error(`Phase config ${filename} declares phase=${data.phase}, expected ${phase}.`);
	if (!data.agent) throw new Error(`Phase config ${filename} is missing required frontmatter: agent.`);
	if (data.tools) throw new Error(`Phase config ${filename} must not declare tools; subagent tools come from the actual agent definition.`);
	if (data.thinking && !VALID_THINKING.has(data.thinking)) throw new Error(`Phase config ${filename} has invalid thinking=${data.thinking}.`);
	if (data.context && !VALID_CONTEXT.has(data.context)) throw new Error(`Phase config ${filename} has invalid context=${data.context}.`);
	return {
		agent: data.agent,
		model: data.model || undefined,
		thinking: data.thinking as RawPhaseConfig["thinking"],
		context: data.context as RawPhaseConfig["context"],
		orchestratorInstruction: section(body, "Orchestrator instruction", filename),
		childPrompt: section(body, "Child prompt", filename),
	};
}

function materializeConfig(raw: RawPhaseConfig): PhaseConfig {
	return {
		agent: raw.agent,
		model: raw.model,
		thinking: raw.thinking,
		context: raw.context,
		orchestratorInstruction: (context) => render(raw.orchestratorInstruction, context),
		childPrompt: (context) => render(raw.childPrompt, context),
	};
}

function loadPhaseConfigs(): Record<RunnablePhase, PhaseConfig> {
	return Object.fromEntries(
		(Object.entries(PHASE_FILES) as Array<[RunnablePhase, string]>).map(([phase, filename]) => [phase, materializeConfig(readRawPhaseConfig(phase, filename))]),
	) as Record<RunnablePhase, PhaseConfig>;
}

export const PHASE_CONFIG: Record<RunnablePhase, PhaseConfig> = loadPhaseConfigs();
