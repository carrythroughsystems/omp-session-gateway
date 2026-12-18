import type { AgentEvent, SessionEntry } from "@oh-my-pi/pi-wire";
import { formatNumber } from "../vendor/pi-utils/format";
import type { Notice } from "./client";

// Browser subset of the pinned upstream compaction labels and portable symbols.
// Keep presentation independent of coding-agent internals and the TUI runtime.
const COMPACTION_LABELS = {
	remote: { glyph: "☁️", pending: "Server compaction", running: "Server compacting", done: "Server compacted" },
	snapcompact: { glyph: "📸", pending: "Snapcompact", running: "Snapcompacting", done: "Snapcompacted" },
	handoff: { glyph: "🤝", pending: "Handoff", running: "Handing off", done: "Handed off" },
	soft: { glyph: "🪶", pending: "Soft compaction", running: "Soft compacting", done: "Soft compacted" },
	spotlight: { glyph: "🔦", pending: "Spotlight", running: "Spotlighting", done: "Spotlit" },
	shake: { glyph: "🫨", pending: "Shake", running: "Shaking", done: "Shaken" },
	smolscan: { glyph: "🤌", pending: "Smolscan", running: "Smolscanning", done: "Smolscanned" },
};
const GENERIC = { glyph: "📦", pending: "Compaction", running: "Compacting", done: "Compacted" };
const SHAKE_DELTA_TYPE = "shake-delta-v1";

export const IDLE_COMPACTION_MARKER_MESSAGE_TYPE = "idle-compaction-marker";

type CompactionMethod = keyof typeof COMPACTION_LABELS;
type CompactionPhase = "pending" | "running" | "done";

export interface IdleCompactionMarkerInfo {
	readonly method: CompactionMethod;
	readonly trigger: "idle-timer" | "cold-resume" | "model-switch" | "shake";
	readonly tokensBefore: number;
	readonly tokensAfter?: number;
	readonly tokensFreed?: number;
	readonly fallbackFrom?: CompactionMethod;
}

function isCompactionMethod(value: unknown): value is CompactionMethod {
	return typeof value === "string" && Object.hasOwn(COMPACTION_LABELS, value);
}

function isTokenCount(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isIdleCompactionMarkerInfo(value: unknown): value is IdleCompactionMarkerInfo {
	return (
		typeof value === "object" && value !== null &&
		"method" in value && isCompactionMethod(value.method) &&
		"trigger" in value &&
		(value.trigger === "idle-timer" || value.trigger === "cold-resume" ||
			value.trigger === "model-switch" || value.trigger === "shake") &&
		"tokensBefore" in value && isTokenCount(value.tokensBefore) &&
		(!("tokensAfter" in value) || value.tokensAfter === undefined || isTokenCount(value.tokensAfter)) &&
		(!("tokensFreed" in value) || value.tokensFreed === undefined || isTokenCount(value.tokensFreed)) &&
		(!("fallbackFrom" in value) || value.fallbackFrom === undefined || isCompactionMethod(value.fallbackFrom))
	);
}

function compactionLabel(method: unknown, phase: CompactionPhase, trigger?: unknown): string {
	const labels = isCompactionMethod(method) ? COMPACTION_LABELS[method] : GENERIC;
	const label = `${labels.glyph} ${labels[phase]}`;
	switch (trigger) {
		case "cold-resume":
			return `${label} ❄️`;
		case "idle-timer":
			return `${label} · while idle`;
		case "model-switch":
			return `${label} · on model switch`;
		default:
			return label;
	}
}

function fallbackLabel(method: unknown, fallbackFrom: unknown): string {
	return isCompactionMethod(fallbackFrom) && fallbackFrom !== method
		? ` · fallback from ${COMPACTION_LABELS[fallbackFrom].pending}`
		: "";
}

function formatIdleCompactionLabel(info: IdleCompactionMarkerInfo): string {
	const { trigger, method, fallbackFrom, tokensBefore, tokensAfter, tokensFreed } = info;
	const action = compactionLabel(method, "done", trigger);
	let delta: string;
	if (tokensAfter !== undefined && tokensBefore > 0)
		delta = `${formatNumber(tokensBefore)} → ${formatNumber(tokensAfter)} tokens`;
	else if (tokensFreed !== undefined && tokensFreed > 0) delta = `${formatNumber(tokensFreed)} tokens freed`;
	else delta = `${formatNumber(tokensBefore)} tokens`;
	return `${action} · ${delta}${fallbackLabel(method, fallbackFrom)}`;
}

/** Saved shake entries without a marker remain bookkeeping; old compactions still show a generic divider. */
export function compactionEntryLabel(
	entry: SessionEntry & { readonly idle?: { readonly trigger?: unknown; readonly fallbackFrom?: unknown } },
): string | undefined {
	if (entry.type === "compaction") {
		return compactionLabel(entry.method, "done", entry.idle?.trigger) + fallbackLabel(entry.method, entry.idle?.fallbackFrom);
	}
	if (entry.type === "custom_message") {
		if (entry.customType === "handoff") return compactionLabel("handoff", "done");
		if (entry.customType === IDLE_COMPACTION_MARKER_MESSAGE_TYPE) {
			return isIdleCompactionMarkerInfo(entry.details)
				? formatIdleCompactionLabel(entry.details)
				: compactionLabel(undefined, "done");
		}
	}
	if (entry.type === "custom" && entry.customType === SHAKE_DELTA_TYPE) {
		const data = entry.data;
		if (data && typeof data === "object" && "marker" in data && isIdleCompactionMarkerInfo(data.marker)) {
			return formatIdleCompactionLabel(data.marker);
		}
	}
	return undefined;
}

type CompactionEvent = Extract<AgentEvent, { type: "auto_compaction_start" | "auto_compaction_end" }>;

/** A browser notice describes the outcome the host reported, not just the method it requested. */
export function compactionNotice(
	event: CompactionEvent,
	committed?: { readonly method?: unknown; readonly trigger?: IdleCompactionMarkerInfo["trigger"] },
): Required<Pick<Notice, "compaction" | "level" | "message">> {
	if (event.type === "auto_compaction_start") {
		const label = compactionLabel(event.action, "running");
		return { compaction: "running", level: "info", message: `${label} (${event.reason})` };
	}

	const { action } = event;
	const details = event.result?.details;
	const method =
		committed?.method ?? (details && typeof details === "object" && "method" in details ? details.method : action);
	const label = compactionLabel(method, "pending", committed?.trigger);
	const diagnostic = event.errorMessage ? `: ${event.errorMessage}` : "";
	if (event.aborted) return { compaction: "ended", level: "info", message: `${label} cancelled${diagnostic}` };
	if (event.skipped) return { compaction: "ended", level: "info", message: `${label} skipped${diagnostic}` };
	// Model-only shake/spotlight and legacy handoffs can succeed without returning a summary.
	const modelOnly = action === "shake" || action === "spotlight" || action === "handoff";
	if (committed || event.result || (modelOnly && !event.errorMessage)) {
		const done = compactionLabel(method, "done", committed?.trigger);
		return { compaction: "ended", level: event.errorMessage ? "warning" : "info", message: done + diagnostic };
	}
	if (event.errorMessage) {
		// A shake can reclaim some tokens and still warn that a fallback is needed.
		return { compaction: "ended", level: modelOnly ? "warning" : "error", message: label + diagnostic };
	}
	return { compaction: "ended", level: "info", message: `${label} ended` };
}
