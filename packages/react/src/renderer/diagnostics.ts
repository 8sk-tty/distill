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
import { CHART_DRAWING } from "../blocks/chart/recharts-lazy.ts";
import { rechartsSupports } from "../blocks/chart/registry.ts";
import { visibleNodes } from "../layout/index.ts";
import type { EffectiveMode } from "../internal/contracts.ts";
import type { DistillErrorEvent, Mode, RendererDiagnostic, Tier } from "../types.ts";
import { withoutReplica } from "./replica.tsx";
import { isUndrawnType } from "./registry-pending.ts";

/** Values of the schema enum that no adapter draws yet (ADR 0002); the supported ones come from the chart registry. */
/** Whether an adapter of the tree draws the type (`useChartSupports`); the built-in list without one. */
type Supports = (chartType: string) => boolean;

const isReservedChartType = (chartType: string, supports: Supports): boolean =>
  (CHART_TYPES as readonly string[]).includes(chartType) && !supports(chartType);

export type CapabilityFallback = { kind: "unsupported" } | { kind: "data-error" };

export interface CapabilityAnalysis {
  /** What to report. What a node SHOWS instead of its block is `nodeFallback()`, read by the frame. */
  diagnostics: RendererDiagnostic[];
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
  supports: Supports = rechartsSupports,
): CapabilityFallback | undefined {
  if (node.status !== "ok") return undefined;
  const b = node.block;
  if (isUndrawnType(b.type)) return { kind: "unsupported" };
  // Unreachable through DistillRenderer, which re-parses with the same `blocks`; a safe fallback.
  if (b.type === "custom" && !customNames.has(b.name)) return { kind: "unsupported" };
  if (b.type === "chart" && !supports(b.props.chartType)) return { kind: "unsupported" };
  if (b.dataset !== undefined) {
    const entry = Object.hasOwn(document.datasets, b.dataset)
      ? document.datasets[b.dataset]
      : undefined;
    if (entry === undefined || entry.status !== "ok") return { kind: "data-error" };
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
 * Capability checks: what this renderer version cannot draw (reserved chart types,
 * `control: "segmented"`). Hidden blocks (R3) are skipped.
 * `_customNames` is unused: the parser already reports an unregistered name
 * (`unknown_custom_block`). The parameter stays so that callers do not change.
 */
export function analyzeCapabilities(
  document: ParsedDocument,
  mode: Mode,
  _customNames: { has(name: string): boolean },
  tier?: Tier,
  supports: Supports = rechartsSupports,
): CapabilityAnalysis {
  const diagnostics: RendererDiagnostic[] = [];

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
    // The replicas of a repeat draw its template.
    const drawn = b.type === "repeat" ? b.props.template : b;
    if (drawn.type === "chart" && isReservedChartType(drawn.props.chartType, supports)) {
      diagnostics.push(
        warn(
          "unsupported_chart_type",
          [...path, ...(b.type === "repeat" ? ["props", "template"] : []), "props", "chartType"],
          `chartType "${drawn.props.chartType}" is not supported yet`,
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

/**
 * One `ready_timeout` per timed-out block. Readiness keys are node paths (ids may repeat), or the hold for the code
 * that draws charts, which times out only when no chart on screen waits for it.
 */
export function timeoutDiagnostics(
  document: ParsedDocument,
  blockKeys: readonly string[],
): RendererDiagnostic[] {
  return blockKeys.map((key) => {
    if (key === CHART_DRAWING)
      return {
        code: "ready_timeout",
        severity: "error",
        category: "semantic",
        path: ["root"],
        message: "the code that draws charts did not load in time",
      };
    // A replica's key is below the repeat's path; the diagnostic names the repeat.
    const node = findByPath(document.root, withoutReplica(key));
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

/** The values of a `repeat` past its `max`: they are counted on screen, not drawn. */
export function repeatTruncatedDiagnostic(
  path: string,
  blockId: string,
  omitted: number,
): RendererDiagnostic {
  return {
    code: "repeat_truncated",
    severity: "warning",
    category: "semantic",
    path: [...nodePathToDiagnosticPath(path), "props", "max"],
    message: `${omitted} values past "max" are not drawn`,
    blockId,
  };
}
