/**
 * Renderer diagnostics (R2): capability checks of this version, the one-time static emission
 * plan, the runtime `report()` dedupe, and ready_timeout. React-free; the component only wires
 * these to effects and callbacks.
 */
import {
  CHART_TYPES,
  type BlockNode,
  type Diagnostic,
  type DiagnosticPath,
  type ParsedDocument,
  type ParseResult,
} from "@8sk-tty/distill-schema";
import { visibleNodes } from "../layout/index.ts";
import type { EffectiveMode } from "../internal/contracts.ts";
import type { DistillErrorEvent, Mode, RendererDiagnostic, Tier } from "../types.ts";
import { isUndrawnType } from "./registry-pending.ts";

/** Chart types drawn so far (v0.1 bar / line / area, M3 pie / donut); the other values of the schema enum are reserved (ADR 0002). */
export const SUPPORTED_CHART_TYPES: readonly string[] = ["bar", "line", "area", "pie", "donut"];
const RESERVED_CHART_TYPES = new Set<string>(
  CHART_TYPES.filter((t) => !SUPPORTED_CHART_TYPES.includes(t)),
);

export type CapabilityFallback = { kind: "unsupported" } | { kind: "data-error" };

export interface CapabilityAnalysis {
  /** What to report. What a node SHOWS instead of its block is `nodeFallback()`, read by the frame. */
  diagnostics: RendererDiagnostic[];
}

export function effectiveModeOf(mode: Mode): EffectiveMode {
  return mode === "slides" ? "report" : mode;
}

/** "root.children[2]" → ["root", "children", 2] (the shape of parser diagnostic paths). */
export function nodePathToDiagnosticPath(path: string): DiagnosticPath {
  const out: DiagnosticPath = [];
  for (const m of path.matchAll(/([^.[\]]+)|\[(\d+)\]/g))
    out.push(m[2] !== undefined ? Number(m[2]) : (m[1] as string));
  return out;
}

export function diagnosticKey(d: { code: string; path: DiagnosticPath }): string {
  return `${d.code}|${JSON.stringify(d.path)}`;
}

function warn(
  code: RendererDiagnostic["code"],
  path: DiagnosticPath,
  message: string,
  blockId?: string,
): RendererDiagnostic {
  const d: RendererDiagnostic = { code, severity: "warning", category: "semantic", path, message };
  if (blockId !== undefined) d.blockId = blockId;
  return d;
}

/** What the frame shows instead of the block, decided per node (any mode). */
export function nodeFallback(
  document: ParsedDocument,
  node: BlockNode,
  customNames: { has(name: string): boolean },
): CapabilityFallback | undefined {
  if (node.status !== "ok") return undefined;
  const b = node.block;
  if (isUndrawnType(b.type)) return { kind: "unsupported" };
  // Unreachable through DistillRenderer, which re-parses with the same `blocks`; a safe fallback.
  if (b.type === "custom" && !customNames.has(b.name)) return { kind: "unsupported" };
  if (b.type === "chart" && !SUPPORTED_CHART_TYPES.includes(b.props.chartType))
    return { kind: "unsupported" };
  if (b.dataset !== undefined) {
    const entry = Object.hasOwn(document.datasets, b.dataset)
      ? document.datasets[b.dataset]
      : undefined;
    if (entry === undefined || entry.status !== "ok") return { kind: "data-error" };
    if (entry.dataset.type === "url") return { kind: "unsupported" };
  }
  return undefined;
}

/** The first node of each undrawn kind in ANY mode; nothing below an undrawn node is visited. */
function firstUndrawnNodes(root: BlockNode): Map<string, { path: string; blockId?: string }> {
  const first = new Map<string, { path: string; blockId?: string }>();
  const visit = (node: BlockNode): void => {
    if (node.status !== "ok") return;
    const { type, id } = node.block;
    if (!isUndrawnType(type)) node.children.forEach(visit);
    else if (!first.has(type)) first.set(type, { path: node.path, blockId: id });
  };
  visit(root);
  return first;
}

/**
 * Capability checks: what this renderer version cannot draw (url datasets, reserved chart types,
 * `control: "segmented"`, filters bound to url datasets, `mode: "slides"`). Hidden blocks (R3) are
 * skipped.
 * `_customNames` is unused: the parser already reports an unregistered name
 * (`unknown_custom_block`). The parameter stays so that callers do not change.
 */
export function analyzeCapabilities(
  document: ParsedDocument,
  rawMode: Mode,
  _customNames: { has(name: string): boolean },
  tier?: Tier,
): CapabilityAnalysis {
  const mode = effectiveModeOf(rawMode);
  const diagnostics: RendererDiagnostic[] = [];

  if (rawMode === "slides")
    diagnostics.push(
      warn("unsupported_mode", [], 'mode "slides" is not supported yet; rendered as "report"'),
    );
  document.filters.forEach((filter, i) => {
    filter.bindings.forEach(({ dataset: key }, j) => {
      const entry = Object.hasOwn(document.datasets, key) ? document.datasets[key] : undefined;
      if (entry?.status !== "ok" || entry.dataset.type !== "url") return;
      diagnostics.push(
        warn(
          "unsupported_dataset",
          ["filters", i, "bindings", j],
          `filter "${filter.id}" is bound to dataset "${key}" of type "url", which this version cannot load`,
        ),
      );
    });
  });

  for (const [key, entry] of Object.entries(document.datasets)) {
    if (entry.status === "ok" && entry.dataset.type === "url") {
      diagnostics.push(
        warn(
          "unsupported_dataset",
          ["datasets", key],
          `dataset "${key}" has type "url", which this version cannot load`,
        ),
      );
    }
  }

  const undrawn = firstUndrawnNodes(document.root);
  const reportedUndrawn = new Set<string>();
  /**
   * Checks a node that is visible in this mode, then its visible children.
   * One `unsupported_block` per kind serves every mode: the screen and the print copy see different
   * nodes first, and report() drops a repeat only when code + path match. So its path / blockId
   * name the first such node in the document, which may be hidden in this mode.
   */
  const walk = (node: BlockNode): void => {
    if (node.status !== "ok") return;
    const b = node.block;
    const path = nodePathToDiagnosticPath(node.path);
    if (isUndrawnType(b.type)) {
      if (!reportedUndrawn.has(b.type)) {
        reportedUndrawn.add(b.type);
        const first = undrawn.get(b.type)!; // this visible node is one of those it saw
        diagnostics.push(
          warn(
            "unsupported_block",
            [...nodePathToDiagnosticPath(first.path), "type"],
            `block type "${b.type}" is not drawn by this version`,
            first.blockId,
          ),
        );
      }
      return; // nothing below it is mounted, so nothing below it is reported
    }
    if (b.type === "chart" && RESERVED_CHART_TYPES.has(b.props.chartType)) {
      diagnostics.push(
        warn(
          "unsupported_chart_type",
          [...path, "props", "chartType"],
          `chartType "${b.props.chartType}" is not supported yet`,
          b.id,
        ),
      );
    }
    if (b.type === "switch" && b.props.control === "segmented") {
      diagnostics.push(
        warn(
          "unsupported_control",
          [...path, "props", "control"],
          'control "segmented" is not supported yet; shown as tabs',
          b.id,
        ),
      );
    }
    for (const child of visibleNodes(node.children, mode, tier)) walk(child);
  };
  for (const root of visibleNodes([document.root], mode, tier)) walk(root);

  return { diagnostics };
}

/** What was already emitted for one scope (a document version + an effective mode). */
export interface StaticEmitState {
  scope: string;
  /** `diagnosticKey` (code + path) of everything emitted in this scope. */
  seen: ReadonlySet<string>;
}

export interface StaticEmitPlan {
  /** Remember this and pass it back next time (StrictMode runs effects twice: nothing repeats). */
  state: StaticEmitState;
  event: DistillErrorEvent | undefined;
}

/**
 * R2: parser + capability diagnostics are ONE event per batch, and within one scope (document
 * version + EFFECTIVE mode) each code + path is emitted at most once. A new document or a changed
 * effective mode starts a new batch with the full list; `report` ↔ `slides` (same effective mode)
 * therefore sends only what is new (`unsupported_mode`).
 */
export function planStaticEmit(
  prev: StaticEmitState | undefined,
  result: ParseResult,
  capability: readonly RendererDiagnostic[],
  version: number,
  mode: EffectiveMode,
): StaticEmitPlan {
  if (!result.success) {
    const scope = `fatal|${version}`;
    const state: StaticEmitState = { scope, seen: new Set() };
    return {
      state,
      event: prev?.scope === scope ? undefined : { kind: "fatal", diagnostics: result.diagnostics },
    };
  }
  const scope = `${version}|${mode}`;
  const seen = new Set(prev?.scope === scope ? prev.seen : []);
  const fresh: (Diagnostic | RendererDiagnostic)[] = [];
  for (const d of [...result.diagnostics, ...capability]) {
    const key = diagnosticKey(d);
    if (seen.has(key)) continue;
    seen.add(key);
    fresh.push(d);
  }
  return {
    state: { scope, seen },
    event: fresh.length === 0 ? undefined : { kind: "diagnostics", diagnostics: fresh },
  };
}

export interface Reporter {
  /** Forwards the diagnostic unless this code + path was already reported for the document. */
  report(diagnostic: RendererDiagnostic): void;
  /** Records a diagnostic that went out another way (the static event) so a later report() drops it. */
  mark(diagnostic: { code: string; path: DiagnosticPath }): void;
}

export function createReporter(forward: (diagnostic: RendererDiagnostic) => void): Reporter {
  const seen = new Set<string>();
  return {
    mark(d) {
      seen.add(diagnosticKey(d));
    },
    report(d) {
      const key = diagnosticKey(d);
      if (seen.has(key)) return;
      seen.add(key);
      forward(d);
    },
  };
}

export interface VersionedReporter {
  version: number;
  reporter: Reporter;
}

/**
 * One reporter per document version: the same holder while the version holds, a fresh one (empty
 * dedupe set) for the next. A fallback that stays mounted across versions reports again from an
 * effect keyed on the version.
 */
export function reporterForVersion(
  prev: VersionedReporter | undefined,
  version: number,
  forward: (diagnostic: RendererDiagnostic) => void,
): VersionedReporter {
  return prev?.version === version ? prev : { version, reporter: createReporter(forward) };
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
export function timeoutDiagnostics(
  document: ParsedDocument,
  blockKeys: readonly string[],
): RendererDiagnostic[] {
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
