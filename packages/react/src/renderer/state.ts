/** Pure state helpers of the renderer (React-free, bun-tested). */
import type { BlockNode } from "@8sk-tty/distill-schema";
import { ignoredOpenEntries, isCollapsibleSection } from "../containers/section-open.ts";
import type { BlockEdit, DistillState, RendererDiagnostic, SortSpec } from "../types.ts";

export const EMPTY_STATE: DistillState = { switch: {}, sort: {} };

export function initialState(defaultState: Partial<DistillState> | undefined): DistillState {
  return { ...EMPTY_STATE, ...defaultState };
}

/** JSON with sorted object keys: equal values give equal strings. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => {
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return v;
  });
}

export function statesEqual(a: DistillState, b: DistillState): boolean {
  return a === b || stableStringify(a) === stableStringify(b);
}

/** Controlled `state` is compared by value: an equal value keeps the previous identity. */
export function resolveControlledState(
  prev: DistillState | undefined,
  next: DistillState,
): DistillState {
  return prev !== undefined && statesEqual(prev, next) ? prev : next;
}

/**
 * The last state this renderer EMITTED (or the controlled `state` prop, resynced on every
 * render). Each update builds on it, so two updates before a controlled parent re-renders both
 * survive. The component keeps one in a ref.
 */
export function createStateStore(initial: DistillState) {
  let last = initial;
  return {
    get: (): DistillState => last,
    /** Every render: the controlled prop is the truth (the parent may have ignored a change). */
    sync(state: DistillState): void {
      last = resolveControlledState(last, state);
    },
    /** Applies `change` to the last state; returns the new state, or undefined when nothing changed. */
    apply(change: (state: DistillState) => DistillState): DistillState | undefined {
      const next = change(last);
      if (next === last) return undefined;
      last = next;
      return next;
    },
  };
}

/** Returns the same object when nothing changes, so a no-op never starts a generation. */
export function applySwitch(
  state: DistillState,
  blockId: string,
  candidateId: string,
): DistillState {
  if (state.switch[blockId] === candidateId) return state;
  return { ...state, switch: { ...state.switch, [blockId]: candidateId } };
}

/**
 * Stores a table's requested sort as given. It is NOT sanitized here: R4 gives that to
 * `resolveEffectiveSort()` in the data layer, which the frame calls when it builds the request.
 */
export function applySort(state: DistillState, blockId: string, sort: SortSpec[]): DistillState {
  const prev = state.sort[blockId];
  if (prev !== undefined && stableStringify(prev) === stableStringify(sort)) return state;
  return { ...state, sort: { ...state.sort, [blockId]: sort } };
}

/** Replaces the hidden series of a chart; an empty list removes the entry. Same object if unchanged. */
export function applyHiddenSeries(
  state: DistillState,
  blockId: string,
  names: readonly string[],
): DistillState {
  const prev = state.hiddenSeries?.[blockId];
  if (names.length === 0) {
    if (prev === undefined) return state;
    const { [blockId]: _gone, ...rest } = state.hiddenSeries ?? {};
    return { ...state, hiddenSeries: rest };
  }
  if (prev !== undefined && stableStringify(prev) === stableStringify(names)) return state;
  return { ...state, hiddenSeries: { ...state.hiddenSeries, [blockId]: [...names] } };
}

const NO_NAMES: readonly string[] = [];

/** The hidden series of a chart as the chart reads them (a malformed entry is none). */
export function hiddenSeriesOf(state: DistillState, blockId: string): readonly string[] {
  const v: unknown = state.hiddenSeries?.[blockId];
  return Array.isArray(v) && v.every((n) => typeof n === "string") ? (v as string[]) : NO_NAMES;
}

/**
 * The plain per-section reading behind `ctx.openSectionFor`: the OWN `state.openSections` entry when it is a
 * boolean, else the `defaultOpen` you pass. It knows nothing of accordion groups, nesting or what renders;
 * `Section` decides with `isSectionOpen` (containers/section-open.ts), which does.
 */
export function openSectionOf(
  state: DistillState,
  sectionId: string,
  defaultOpen: boolean,
): boolean {
  const v: unknown =
    state.openSections && Object.hasOwn(state.openSections, sectionId)
      ? state.openSections[sectionId]
      : undefined;
  return typeof v === "boolean" ? v : defaultOpen;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function stateDiagnostic(
  code: "series_state_invalid" | "section_state_invalid",
  key: "hiddenSeries" | "openSections",
  id: string | undefined,
  message: string,
): RendererDiagnostic {
  return {
    code,
    severity: "warning",
    category: "semantic",
    path: id === undefined ? ["state", key] : ["state", key, id],
    message,
  };
}

/**
 * Checks `state.hiddenSeries` and `state.openSections` against the document: the shape, and that
 * every id names a block of the document (a chart for `hiddenSeries`, a `collapsible` section for
 * `openSections`: a titled `collapsible` section, the same test the renderer uses; an untitled one has
 * no heading to hold a button and no state). For a chart other than pie / donut every name must be one of
 * its `series[].field`; pie / donut names are categories and are not checked. Of the `true` entries of one
 * `accordionGroup` only the open chain stays: the first in document order and the `true` entries nested one
 * inside the other below it (what `isSectionOpen` honours when every member counts, `ignoredOpenEntries`
 * in containers/section-open.ts; `applyOpenSection` makes such chains). The sanitizer has no view, so a
 * `true` entry that only a narrower view would honour (the first one is hidden at that tier) is dropped. What does not fit is dropped and
 * reported (`series_state_invalid`, `section_state_invalid`). Returns the SAME state object when nothing
 * had to be dropped. The kept entries are built in a `Map`, so an id named `__proto__` stays an own entry.
 */
export function sanitizeStateExtras(
  state: DistillState,
  root: BlockNode,
): { state: DistillState; diagnostics: RendererDiagnostic[] } {
  const hasSeries = state.hiddenSeries !== undefined;
  const hasSections = state.openSections !== undefined;
  if (!hasSeries && !hasSections) return { state, diagnostics: [] };

  // chart id -> its `series[].field` names; undefined for a pie / donut (see below).
  const charts = new Map<string, ReadonlySet<string> | undefined>();
  const visit = (node: BlockNode): void => {
    if (node.status !== "ok") return;
    const { block } = node;
    if (block.type === "chart") {
      const props = (block.props ?? {}) as { chartType?: unknown; series?: unknown };
      // A pie / donut hides categories (the values of the x column), which only the data knows:
      // those names are left unchecked here and the chart ignores the ones it does not have.
      const byCategory = props.chartType === "pie" || props.chartType === "donut";
      const fields = Array.isArray(props.series)
        ? (props.series as { field?: unknown }[]).flatMap((s) =>
            typeof s?.field === "string" ? [s.field] : [],
          )
        : [];
      charts.set(block.id, byCategory ? undefined : new Set(fields));
    }
    for (const child of node.children) visit(child);
  };
  visit(root);

  const diagnostics: RendererDiagnostic[] = [];
  let next = state;

  if (hasSeries) {
    const raw: unknown = state.hiddenSeries;
    if (!isPlainObject(raw)) {
      diagnostics.push(
        stateDiagnostic(
          "series_state_invalid",
          "hiddenSeries",
          undefined,
          "`state.hiddenSeries` is not an object; it is ignored.",
        ),
      );
      const { hiddenSeries: _gone, ...rest } = next;
      next = rest;
    } else {
      const kept: Record<string, string[]> = {};
      let changed = false;
      for (const [id, names] of Object.entries(raw)) {
        const fits = Array.isArray(names) && names.every((n) => typeof n === "string");
        if (fits && charts.has(id)) {
          const fields = charts.get(id);
          const known =
            fields === undefined
              ? (names as string[])
              : (names as string[]).filter((n) => fields.has(n));
          if (known.length === (names as string[]).length) kept[id] = names as string[];
          else {
            changed = true;
            const unknown = (names as string[]).filter((n) => !known.includes(n));
            diagnostics.push(
              stateDiagnostic(
                "series_state_invalid",
                "hiddenSeries",
                id,
                `\`state.hiddenSeries.${id}\` names ${unknown.map((n) => `"${n}"`).join(", ")}, which ${unknown.length === 1 ? "is not a series" : "are not series"} of the chart; dropped.`,
              ),
            );
            if (known.length > 0) kept[id] = known;
          }
        } else {
          changed = true;
          diagnostics.push(
            stateDiagnostic(
              "series_state_invalid",
              "hiddenSeries",
              id,
              fits
                ? `\`state.hiddenSeries\` names "${id}", which is not a chart of the document; it is dropped.`
                : `\`state.hiddenSeries.${id}\` is not a list of series names; it is dropped.`,
            ),
          );
        }
      }
      if (changed) next = { ...next, hiddenSeries: kept };
    }
  }

  if (hasSections) {
    const raw: unknown = state.openSections;
    if (!isPlainObject(raw)) {
      diagnostics.push(
        stateDiagnostic(
          "section_state_invalid",
          "openSections",
          undefined,
          "`state.openSections` is not an object; it is ignored.",
        ),
      );
      const { openSections: _gone, ...rest } = next;
      next = rest;
    } else {
      // A Map, not a `{}`: `kept["__proto__"] = true` on an object literal sets nothing (m3 review).
      const kept = new Map<string, boolean>();
      for (const [id, open] of Object.entries(raw)) {
        // Only a collapsible section has an open / closed state (m3.md 3.12).
        if (typeof open === "boolean" && isCollapsibleSection(root, id)) kept.set(id, open);
        else
          diagnostics.push(
            stateDiagnostic(
              "section_state_invalid",
              "openSections",
              id,
              typeof open === "boolean"
                ? `\`state.openSections\` names "${id}", which is not a collapsible section of the document; it is dropped.`
                : `\`state.openSections.${id}\` is not true or false; it is dropped.`,
            ),
          );
      }
      // One open chain per accordionGroup: what `isSectionOpen` honours (the first `true` in document
      // order and the `true` entries nested inside it, one inside the other). The other `true` entries of
      // that group are dropped.
      for (const { id, group, by } of ignoredOpenEntries(root, (held) => kept.get(held) === true)) {
        kept.delete(id);
        diagnostics.push(
          stateDiagnostic(
            "section_state_invalid",
            "openSections",
            id,
            `\`state.openSections\` opens "${id}", but the accordion group "${group}" is already open at "${by}" and "${id}" is not nested in it; it is dropped.`,
          ),
        );
      }
      if (kept.size !== Object.keys(raw).length)
        next = { ...next, openSections: Object.fromEntries(kept) };
    }
  }

  return { state: next, diagnostics };
}

/** Edits waiting for the host's answer, tagged with the document version they belong to. */
export interface ProvisionalEdits {
  version: number;
  edits: ReadonlyMap<string, BlockEdit>;
}

const NO_EDITS: ReadonlyMap<string, BlockEdit> = new Map();

export function emptyProvisionalEdits(version: number): ProvisionalEdits {
  return { version, edits: NO_EDITS };
}

/** A new document version clears every provisional edit; otherwise sets or clears one block's. */
export function applyProvisionalEdit(
  prev: ProvisionalEdits,
  version: number,
  blockId: string,
  edit: BlockEdit | undefined,
): ProvisionalEdits {
  const base = prev.version === version ? prev.edits : NO_EDITS;
  if (edit === undefined) {
    if (!base.has(blockId)) return prev.version === version ? prev : emptyProvisionalEdits(version);
    const next = new Map(base);
    next.delete(blockId);
    return { version, edits: next };
  }
  const next = new Map(base);
  next.set(blockId, edit);
  return { version, edits: next };
}
