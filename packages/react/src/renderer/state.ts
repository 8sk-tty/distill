/** Pure state helpers of the renderer (React-free, bun-tested). */
import type { Block, BlockNode, ParsedDocument } from "@8sk-tty/distill-schema";
import {
  cleanOpenSections,
  expandRepeat,
  replicaState,
  stableStringify,
} from "@8sk-tty/distill-schema/internal";
import type { BlockEdit, DistillState, RendererDiagnostic, SortSpec } from "../types.ts";

export const EMPTY_STATE: DistillState = { switch: {}, sort: {} };

export function initialState(defaultState: Partial<DistillState> | undefined): DistillState {
  return { ...EMPTY_STATE, ...defaultState };
}

export { stableStringify };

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
  if (state.switch?.[blockId] === candidateId) return state;
  return { ...state, switch: { ...state.switch, [blockId]: candidateId } };
}

/**
 * Stores a table's requested sort as given. It is NOT sanitized here: R4 gives that to
 * `resolveEffectiveSort()` in the data layer, which the frame calls when it builds the request.
 */
export function applySort(state: DistillState, blockId: string, sort: SortSpec[]): DistillState {
  const prev = state.sort?.[blockId];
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

/**
 * `applySort` / `applyHiddenSeries` for replica `n` of a `repeat`: `state.repeat[repeatId][n]`.
 * Empty hidden series remove the key, and empty entries go with it. Same object if unchanged.
 */
export function applyReplica(
  state: DistillState,
  repeatId: string,
  n: number,
  change: { sort: SortSpec[] } | { hiddenSeries: readonly string[] },
): DistillState {
  const prev = replicaState(state.repeat, { repeatId, n });
  const next = { ...prev };
  if ("sort" in change) next.sort = change.sort;
  else if (change.hiddenSeries.length > 0) next.hiddenSeries = [...change.hiddenSeries];
  else delete next.hiddenSeries;
  if (stableStringify(prev ?? {}) === stableStringify(next)) return state;
  const entries = new Map(Object.entries(ownEntry(state.repeat, repeatId) ?? {}));
  if (Object.keys(next).length > 0) entries.set(String(n), next);
  else entries.delete(String(n));
  const repeats = new Map(Object.entries(state.repeat ?? {}));
  if (entries.size > 0) repeats.set(repeatId, Object.fromEntries(entries));
  else repeats.delete(repeatId);
  return { ...state, repeat: Object.fromEntries(repeats) };
}

/** An id such as `constructor` must not read `Object.prototype`. */
function ownEntry<T>(map: Record<string, T> | undefined, key: string): T | undefined {
  return map && Object.hasOwn(map, key) ? map[key] : undefined;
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
  key: "hiddenSeries" | "openSections" | "repeat",
  id: string | undefined,
  message: string,
  ...rest: string[]
): RendererDiagnostic {
  return {
    code,
    severity: "warning",
    category: "semantic",
    path: id === undefined ? ["state", key] : ["state", key, id, ...rest],
    message,
  };
}

/**
 * Checks `state.hiddenSeries`, `state.openSections` and `state.repeat` (`sanitizeRepeat`) against the
 * document: the shape, and that
 * every id names a block of the document (a chart for `hiddenSeries`, a `collapsible` section for
 * `openSections`: a titled `collapsible` section, the same test the renderer uses; an untitled one has
 * no heading to hold a button and no state). For a chart other than pie / donut every name must be one of
 * its `series[].field`; pie / donut names are categories and are not checked. Of the `true` entries of one
 * `accordionGroup` only the open chain stays: the first in document order and the `true` entries nested one
 * inside the other below it (what `isSectionOpen` honours when every member counts, `cleanOpenSections`
 * in the schema package; `applyOpenSection` makes such chains). The sanitizer has no view, so a
 * `true` entry that only a narrower view would honour (the first one is hidden at that tier) is dropped. What does not fit is dropped and
 * reported (`series_state_invalid`, `section_state_invalid`). Returns the SAME state object when nothing
 * had to be dropped. The kept entries are built in a `Map`, so an id named `__proto__` stays an own entry.
 * A `state.switch` or `state.sort` that is not an object is replaced by an empty one, without a
 * diagnostic: everything downstream reads them by block id.
 */
export function sanitizeStateExtras(
  state: DistillState,
  root: BlockNode,
  datasets: ParsedDocument["datasets"] = {},
): { state: DistillState; diagnostics: RendererDiagnostic[] } {
  const readable =
    isPlainObject(state.switch) && isPlainObject(state.sort)
      ? state
      : {
          ...state,
          switch: isPlainObject(state.switch) ? state.switch : {},
          sort: isPlainObject(state.sort) ? state.sort : {},
        };
  const hasSeries = state.hiddenSeries !== undefined;
  const hasSections = state.openSections !== undefined;
  const hasRepeat = state.repeat !== undefined;
  if (!hasSeries && !hasSections && !hasRepeat) return { state: readable, diagnostics: [] };

  // chart id -> its `series[].field` names; undefined for a pie / donut (see below).
  const charts = new Map<string, ReadonlySet<string> | undefined>();
  const repeats = new Map<string, Extract<Block, { type: "repeat" }>>();
  const visit = (node: BlockNode): void => {
    if (node.status !== "ok") return;
    const { block } = node;
    if (block.type === "chart") charts.set(block.id, seriesNames(block.props));
    if (block.type === "repeat") repeats.set(block.id, block);
    for (const child of node.children) visit(child);
  };
  visit(root);

  const diagnostics: RendererDiagnostic[] = [];
  let next = readable;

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
      // The rule is shared with `getInitialQueries`; this file only words what it dropped.
      const { entries: kept, dropped } = cleanOpenSections(root, raw);
      for (const entry of dropped) {
        const { id } = entry;
        diagnostics.push(
          stateDiagnostic(
            "section_state_invalid",
            "openSections",
            id,
            entry.reason === "not_in_chain"
              ? `\`state.openSections\` opens "${id}", but the accordion group "${entry.group}" is already open at "${entry.by}" and "${id}" is not nested in it; it is dropped.`
              : entry.reason === "not_collapsible"
                ? `\`state.openSections\` names "${id}", which is not a collapsible section of the document; it is dropped.`
                : `\`state.openSections.${id}\` is not true or false; it is dropped.`,
          ),
        );
      }
      if (kept.size !== Object.keys(raw).length)
        next = { ...next, openSections: Object.fromEntries(kept) };
    }
  }

  if (hasRepeat) {
    const clean = sanitizeRepeat(state.repeat, repeats, datasets, diagnostics);
    if (stableStringify(clean) !== stableStringify(state.repeat)) next = { ...next, repeat: clean };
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

/**
 * The `series[].field` names of a chart, the ones its `hiddenSeries` may hold. Undefined for a pie /
 * donut: it hides categories (the values of the x column), which only the data knows, so those names
 * are left unchecked and the chart ignores the ones it does not have.
 */
function seriesNames(props: unknown): ReadonlySet<string> | undefined {
  const { chartType, series } = (props ?? {}) as { chartType?: unknown; series?: unknown };
  if (chartType === "pie" || chartType === "donut") return undefined;
  return new Set(
    Array.isArray(series)
      ? (series as { field?: unknown }[]).flatMap((s) =>
          typeof s?.field === "string" ? [s.field] : [],
        )
      : [],
  );
}

/**
 * `state.repeat`, in the manner of `hiddenSeries` above: an entry of an id that is no repeat of the
 * document, or of a number it has no replica for, is dropped without a diagnostic (the data behind a
 * document changes). Hidden series the template cannot have are dropped with `series_state_invalid`.
 */
function sanitizeRepeat(
  value: unknown,
  repeats: ReadonlyMap<string, Extract<Block, { type: "repeat" }>>,
  datasets: ParsedDocument["datasets"],
  diagnostics: RendererDiagnostic[],
): NonNullable<DistillState["repeat"]> {
  const kept = new Map<string, NonNullable<DistillState["repeat"]>[string]>();
  if (!isPlainObject(value)) {
    diagnostics.push(
      stateDiagnostic("series_state_invalid", "repeat", undefined, "state.repeat is not an object"),
    );
    return {};
  }
  for (const [repeatId, entries] of Object.entries(value)) {
    const block = repeats.get(repeatId);
    if (!block || !isPlainObject(entries)) continue;
    const dataset = datasets[block.dataset!];
    const expansion = dataset?.status === "ok" ? expandRepeat(block, dataset.dataset) : undefined;
    // Not known yet (a url dataset without `values`): every number is kept.
    const count =
      expansion === "pending" ? Number.POSITIVE_INFINITY : (expansion?.replicas.length ?? 0);
    const template = block.props.template;
    const names = template.type === "chart" ? seriesNames(template.props) : new Set<string>();
    const replicas = new Map<string, NonNullable<DistillState["repeat"]>[string][string]>();
    for (const [key, entry] of Object.entries(entries)) {
      const n = Number(key);
      if (!Number.isInteger(n) || n < 1 || n > count || String(n) !== key) continue;
      if (!isPlainObject(entry)) continue;
      const clean: { sort?: SortSpec[]; hiddenSeries?: string[] } = {};
      if (Array.isArray(entry.sort)) clean.sort = entry.sort as SortSpec[];
      const hidden: unknown = entry.hiddenSeries;
      if (hidden !== undefined) {
        const list = Array.isArray(hidden) ? hidden : [];
        const fit = list.filter(
          (v): v is string => typeof v === "string" && (names?.has(v) ?? true),
        );
        if (!Array.isArray(hidden) || fit.length !== list.length) {
          diagnostics.push(
            stateDiagnostic(
              "series_state_invalid",
              "repeat",
              repeatId,
              `state.repeat of "${repeatId}" hides series its template does not have`,
              key,
              "hiddenSeries",
            ),
          );
        }
        if (fit.length > 0) clean.hiddenSeries = fit;
      }
      if (Object.keys(clean).length > 0) replicas.set(key, clean);
    }
    if (replicas.size > 0) kept.set(repeatId, Object.fromEntries(replicas));
  }
  return Object.fromEntries(kept);
}
