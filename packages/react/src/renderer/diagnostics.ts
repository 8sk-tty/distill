/**
 * Renderer diagnostics (R2): capability checks of this version, the one-time static emission
 * plan, the runtime `report()` dedupe, and ready_timeout. React-free; the component only wires
 * these to effects and callbacks.
 */
import { CHART_TYPES, type BlockNode, type Diagnostic, type DiagnosticPath, type ParsedDocument, type ParseResult } from "@8sk-tty/distill-schema";
import { visibleNodes } from "../layout/index.ts";
import type { EffectiveMode } from "../internal/contracts.ts";
import type { DistillErrorEvent, Mode, RendererDiagnostic } from "../types.ts";

/** Chart types drawn in v0.1; the other values of the schema enum are reserved (ADR 0002). */
export const SUPPORTED_CHART_TYPES: readonly string[] = ["bar", "line", "area"];
const RESERVED_CHART_TYPES = new Set<string>(CHART_TYPES.filter((t) => !SUPPORTED_CHART_TYPES.includes(t)));

export type CapabilityFallback = { kind: "unsupported" } | { kind: "data-error" };

export interface CapabilityAnalysis {
  diagnostics: RendererDiagnostic[];
  /** Fallback per `BlockNode.path`: the frame looks the node up and never re-derives this. */
  fallbacks: Map<string, CapabilityFallback>;
}

export function effectiveModeOf(mode: Mode): EffectiveMode {
  return mode === "slides" ? "report" : mode;
}

/** "root.children[2]" → ["root", "children", 2] (the shape of parser diagnostic paths). */
export function nodePathToDiagnosticPath(path: string): DiagnosticPath {
  const out: DiagnosticPath = [];
  for (const m of path.matchAll(/([^.[\]]+)|\[(\d+)\]/g)) out.push(m[2] !== undefined ? Number(m[2]) : (m[1] as string));
  return out;
}

export function diagnosticKey(d: { code: string; path: DiagnosticPath }): string {
  return `${d.code}|${JSON.stringify(d.path)}`;
}

function warn(code: RendererDiagnostic["code"], path: DiagnosticPath, message: string, blockId?: string): RendererDiagnostic {
  const d: RendererDiagnostic = { code, severity: "warning", category: "semantic", path, message };
  if (blockId !== undefined) d.blockId = blockId;
  return d;
}

/** What the frame shows instead of the block, decided per node (any mode). */
export function nodeFallback(document: ParsedDocument, node: BlockNode, customNames: { has(name: string): boolean }): CapabilityFallback | undefined {
  if (node.status !== "ok") return undefined;
  const b = node.block;
  if (b.type === "custom" && !customNames.has(b.name)) return { kind: "unsupported" };
  if (b.type === "chart" && !SUPPORTED_CHART_TYPES.includes(b.props.chartType)) return { kind: "unsupported" };
  if (b.dataset !== undefined) {
    const entry = Object.hasOwn(document.datasets, b.dataset) ? document.datasets[b.dataset] : undefined;
    if (entry === undefined || entry.status !== "ok") return { kind: "data-error" };
    if (entry.dataset.type === "url") return { kind: "unsupported" };
  }
  return undefined;
}

/**
 * Capability checks: what this renderer version cannot draw (url datasets, reserved chart types,
 * `control: "segmented"`, `filters`, `mode: "slides"`). Hidden blocks (R3) are skipped.
 * `customNames`: the registered custom blocks.
 */
export function analyzeCapabilities(document: ParsedDocument, rawMode: Mode, customNames: { has(name: string): boolean }): CapabilityAnalysis {
  const mode = effectiveModeOf(rawMode);
  const diagnostics: RendererDiagnostic[] = [];
  const fallbacks = new Map<string, CapabilityFallback>();

  if (rawMode === "slides") diagnostics.push(warn("unsupported_mode", [], 'mode "slides" is not supported yet; rendered as "report"'));
  if (document.filters.length > 0) diagnostics.push(warn("filters_ignored", ["filters"], "filters are not applied by this version"));

  for (const [key, entry] of Object.entries(document.datasets)) {
    if (entry.status === "ok" && entry.dataset.type === "url") {
      diagnostics.push(warn("unsupported_dataset", ["datasets", key], `dataset "${key}" has type "url", which this version cannot load`));
    }
  }

  const walk = (node: BlockNode): void => {
    if (node.status !== "ok") return;
    const b = node.block;
    const path = nodePathToDiagnosticPath(node.path);
    if (b.type === "chart" && RESERVED_CHART_TYPES.has(b.props.chartType)) {
      diagnostics.push(warn("unsupported_chart_type", [...path, "props", "chartType"], `chartType "${b.props.chartType}" is not supported yet`, b.id));
    }
    if (b.type === "switch" && b.props.control === "segmented") {
      diagnostics.push(warn("unsupported_control", [...path, "props", "control"], 'control "segmented" is not supported yet; shown as tabs', b.id));
    }
    const fb = nodeFallback(document, node, customNames);
    if (fb) fallbacks.set(node.path, fb);
    for (const child of visibleNodes(node.children, mode)) walk(child);
  };
  for (const root of visibleNodes([document.root], mode)) walk(root);

  return { diagnostics, fallbacks };
}

export interface StaticEmitPlan {
  /** Remember this and pass it back next time: the same key never emits twice. */
  key: string;
  event: DistillErrorEvent | undefined;
}

/**
 * R2: parser + capability diagnostics are ONE event per (document version, effective mode).
 * Calling it again with the key it returned (StrictMode runs effects twice) emits nothing.
 */
export function planStaticEmit(
  prevKey: string | undefined,
  result: ParseResult,
  capability: readonly RendererDiagnostic[],
  version: number,
  mode: EffectiveMode,
): StaticEmitPlan {
  if (!result.success) {
    const key = `fatal|${version}`;
    return { key, event: key === prevKey ? undefined : { kind: "fatal", diagnostics: result.diagnostics } };
  }
  const all: (Diagnostic | RendererDiagnostic)[] = [...result.diagnostics, ...capability];
  const key = `${version}|${mode}|${all.map(diagnosticKey).join(";")}`;
  if (key === prevKey || all.length === 0) return { key, event: undefined };
  return { key, event: { kind: "diagnostics", diagnostics: all } };
}

export interface Reporter {
  /** Forwards the diagnostic unless this code + path was already reported for the document. */
  report(diagnostic: RendererDiagnostic): void;
}

export function createReporter(forward: (diagnostic: RendererDiagnostic) => void): Reporter {
  const seen = new Set<string>();
  return {
    report(d) {
      const key = diagnosticKey(d);
      if (seen.has(key)) return;
      seen.add(key);
      forward(d);
    },
  };
}

function findByPath(node: BlockNode, path: string): BlockNode | undefined {
  if (node.path === path) return node;
  if (node.status !== "ok") return undefined;
  for (const c of node.children) {
    const hit = findByPath(c, path);
    if (hit) return hit;
  }
  return undefined;
}

/** One `ready_timeout` per timed-out block. Readiness keys are node paths (ids may repeat). */
export function timeoutDiagnostics(document: ParsedDocument, blockKeys: readonly string[]): RendererDiagnostic[] {
  return blockKeys.map((key) => {
    const node = findByPath(document.root, key);
    const id = node?.status === "ok" ? node.block.id : node?.id;
    const d: RendererDiagnostic = {
      code: "ready_timeout",
      severity: "error",
      category: "semantic",
      path: nodePathToDiagnosticPath(key),
      message: `block ${id !== undefined ? `"${id}" ` : ""}did not settle in time`,
    };
    if (id !== undefined) d.blockId = id;
    return d;
  });
}
