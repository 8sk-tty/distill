// Bare page for e2e (owned by the orchestrator for M1; T1.12 owns the editor UI in src/*.tsx).
// URL parameters:
//   sample=clean/monthly-report   mode=dashboard|report|slides   target=screen|print
//   width=<px> (renderer box width; default full)   rows=<ref total> (default 100000)
//   delay=<ms> (resolver delay, default 0)   theme=default|shadcn
// T2.5 additions (all optional; without them the page is unchanged):
//   scenario=<name>   a document and a parent behaviour from docs.ts / below:
//                     shared-source | proto-key (key=<sourceKey>) | missing-resolver | missing-resolver-proto | throwing-block |
//                     async-block | hidden-blocks | timezone | controlled | rerender
//                     (custom blocks e2e-throws / e2e-never-settles are registered for every scenario)
//   noResolvers=1     register no resolver at all (implied by missing-resolver; missing-resolver-proto passes a plain {})
//   lock=1            (controlled) the parent ignores onStateChange, so the UI cannot change the state
//   docUrl=<url>      fetch the document from this URL (perf specs serve it with page.route)
// M3 (v0.3) additions, parsed by url-props.ts (the unit test lists every value):
//   palette= colorScheme= dir= density= editable=1 reviewBadge=1   passed to DistillRenderer as they are
//   hiddenSeries=<json> openSections=<json>                         the initial `defaultState` (same shapes as manifest `props` state)
//   cursor=paged|no-total   (1 = paged) serve `paging: "cursor"` datasets from e2e/fixtures/resolver.ts (window.__distill.cursorQueries logs each query)
//   editable=1          also passes an `onBlockEdit` host that applies the edit with applyBlockEdit (window.__distill.edits logs each one);
//                       editFail=1 makes it reject, editDelayMs=<ms> makes it answer late
// The parent exposes `window.__distillParent` (rerender / setState / renders) and, for scenarios, a toolbar
// with data-testid parent-rerender / parent-renders / parent-state.
import {
  type BlockEdit,
  type CursorResolver,
  DistillRenderer,
  type DistillState,
  type Mode,
  type Resolver,
  type Target,
  type Theme,
} from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { applyBlockEdit, type Column } from "@8sk-tty/distill-schema";
import { StrictMode, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  type RecordedCursorQuery,
  recordedCursorResolver,
} from "../../../../e2e/fixtures/resolver.ts";
import { mockResolver, mockRows, samples } from "../samples.ts";
import type { e2eBlocks as E2eBlocks } from "./blocks.tsx";
import { type CursorFixture, readUrlProps } from "./url-props.ts";

declare global {
  interface Window {
    __distill?: {
      ready: boolean;
      errors: number;
      events: unknown[];
      resolverCalls: { sourceKey: string; page: number; aborted: boolean }[];
      // Additive (T2.5)
      /** Successive values of the root's data-distill-ready attribute (MutationObserver; one entry per change; "absent" when removed). */
      readyLog: string[];
      /** performance.now() when onReady first fired (origin = navigation start), or null. */
      readyAt: number | null;
      /** performance.now() when a [data-distill-root] first got data-distill-ready="true" (MutationObserver), or null. */
      readyAttrAt: number | null;
      readyCount: number;
      /** performance.now() when the document was available (after the fetch when docUrl is used), or null. */
      docAt: number | null;
      /** Every state the renderer reported through onStateChange (controlled scenario). */
      stateChanges: DistillState[];
      /** Sort, purpose and filters of every resolver call (same index as resolverCalls). */
      resolverQueries: { sort: unknown; purpose: string; filters: unknown }[];
      // Additive (M3)
      /** Every query of the cursor resolver (cursor=paged), by sourceKey, in call order. */
      cursorQueries: Record<string, RecordedCursorQuery[]>;
      /** Every edit the onBlockEdit host (editable=1) received; `ok` is false when it rejected. */
      edits: { edit: BlockEdit; ok: boolean; reason?: string }[];
    };
    __distillParent?: { rerender(): void; setState(state: DistillState): void; renders(): number };
  }
}

const params = new URLSearchParams(location.search);
const name = params.get("sample") ?? "clean/monthly-report";
const mode = (params.get("mode") ?? "dashboard") as Mode;
const target = (params.get("target") ?? "screen") as Target;
const theme = (params.get("theme") ?? "default") as Theme;
const width = params.get("width");
const rows = Number(params.get("rows") ?? 100_000);
const delay = Number(params.get("delay") ?? 0);
const scenario = params.get("scenario");
const noResolvers = params.get("noResolvers") === "1" || scenario === "missing-resolver";
// missing-resolver-proto hands the renderer a plain `{}` (what an app writes), with no resolver for "toString".
const emptyPlainResolvers = scenario === "missing-resolver-proto";
const lock = params.get("lock") === "1";
const csvExport = params.get("csvExport") === "1";
const urlProps = readUrlProps(location.search);
const docUrl = params.get("docUrl");
const probe: NonNullable<Window["__distill"]> = {
  ready: false,
  errors: 0,
  events: [],
  resolverCalls: [],
  readyLog: [],
  readyAt: null,
  readyAttrAt: null,
  readyCount: 0,
  docAt: null,
  stateChanges: [],
  resolverQueries: [],
  cursorQueries: {},
  edits: [],
};
window.__distill = probe;
// Only scenarios and docUrl pages record the readiness history; the plain page installs nothing extra.
if (scenario || docUrl) {
  new MutationObserver((records) => {
    for (const r of records) {
      const el = r.target as Element;
      if (!el.hasAttribute("data-distill-root")) continue;
      // "absent" when the product removes the attribute (pending); a bare String(null) would hide that as "null"
      const value = el.hasAttribute("data-distill-ready")
        ? (el.getAttribute("data-distill-ready") as string)
        : "absent";
      probe.readyLog.push(value);
      if (value === "true") probe.readyAttrAt ??= performance.now();
    }
  }).observe(document, {
    subtree: true,
    attributes: true,
    attributeFilter: ["data-distill-ready"],
  });
}

function instrumented(inner: Resolver, sourceKey: string): Resolver {
  return async (q) => {
    const call = { sourceKey, page: q.page, aborted: false };
    probe.resolverCalls.push(call);
    probe.resolverQueries.push({
      sort: q.sort ?? null,
      purpose: q.purpose,
      filters: q.filters ?? null,
    });
    q.signal.addEventListener("abort", () => (call.aborted = true));
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    return inner(q);
  };
}

type RefDataset = { type?: string; sourceKey?: string; columns?: Column[]; paging?: string };

/**
 * The union of the columns of the ref datasets (`paging` of "cursor" or not, as asked) per sourceKey. Datasets that
 * share a sourceKey share the resolver (resolvers are keyed by sourceKey in the API), so it serves the union of their
 * columns; the first definition of a column wins.
 */
function refColumns(doc: unknown, cursor: boolean): Map<string, Column[]> {
  const columnsByKey = new Map<string, Map<string, Column>>();
  const datasets = (doc as { datasets?: Record<string, RefDataset> } | undefined)?.datasets ?? {};
  for (const ds of Object.values(datasets)) {
    if (ds.type !== "ref" || !ds.sourceKey || (ds.paging === "cursor") !== cursor) continue;
    const columns = columnsByKey.get(ds.sourceKey) ?? new Map<string, Column>();
    for (const c of ds.columns ?? []) if (!columns.has(c.key)) columns.set(c.key, c);
    columnsByKey.set(ds.sourceKey, columns);
  }
  return new Map([...columnsByKey].map(([key, columns]) => [key, [...columns.values()]]));
}

/**
 * One page resolver per sourceKey, wrapped once. The map has no prototype: a sourceKey such as `__proto__` or
 * `toString` is a plain key.
 */
function buildResolvers(doc: unknown): Record<string, Resolver> {
  const out = Object.create(null) as Record<string, Resolver>;
  for (const [sourceKey, columns] of refColumns(doc, false))
    out[sourceKey] = instrumented(mockResolver(columns, rows), sourceKey);
  return out;
}

/** The `cursor=` fixture of e2e/fixtures/resolver.ts for every `paging: "cursor"` dataset; each logs into `probe.cursorQueries`. */
function buildCursorResolvers(doc: unknown, fixture: CursorFixture) {
  const resolvers = Object.create(null) as Record<string, CursorResolver>;
  for (const [sourceKey, columns] of refColumns(doc, true)) {
    const { resolver, queries } = recordedCursorResolver(
      mockRows(columns, rows),
      columns.map((c) => c.key),
      { withTotal: fixture === "paged" },
    );
    resolvers[sourceKey] = async (q) => {
      // Registered when called, so a resolver React discarded (StrictMode builds the memo twice) leaves no empty log.
      probe.cursorQueries[sourceKey] = queries;
      if (delay > 0) await new Promise((r) => setTimeout(r, delay));
      return resolver(q);
    };
  }
  return resolvers;
}

/** The onBlockEdit host (editable=1): applies the edit to the document the page shows, or fails on purpose. */
function makeEditHost(current: () => unknown, apply: (doc: unknown) => void) {
  return async (edit: BlockEdit) => {
    if (urlProps.editDelayMs > 0) await new Promise((r) => setTimeout(r, urlProps.editDelayMs));
    if (urlProps.editFail) {
      probe.edits.push({ edit, ok: false, reason: "editFail" });
      throw new Error("e2e: the edit host failed on purpose (editFail=1)");
    }
    const result = applyBlockEdit(current(), edit);
    probe.edits.push({ edit, ok: result.ok, ...(result.ok ? {} : { reason: result.reason }) });
    if (!result.ok) throw new Error(`e2e: applyBlockEdit refused the edit: ${result.reason}`);
    apply(result.document);
  };
}

const NO_STATE: DistillState = { switch: {}, sort: {} };

/** What the optional URL parameters load before the first render (nothing for the plain page). */
type Loaded = { doc?: unknown; blocks?: typeof E2eBlocks };

function App({ loaded }: { loaded: Loaded }) {
  const baseDoc =
    loaded.doc ??
    (scenario === "rerender" ? samples["clean/monthly-report"] : undefined) ??
    samples[name];
  // An applied edit replaces the shown document; the resolvers only depend on the datasets, which an edit leaves alone.
  const [edited, setEdited] = useState<unknown>(undefined);
  const doc = edited ?? baseDoc;
  const docRef = useRef(doc);
  docRef.current = doc;
  const onBlockEdit = useMemo(() => makeEditHost(() => docRef.current, setEdited), []);
  const memoResolvers = useMemo(
    () => (emptyPlainResolvers ? {} : noResolvers ? undefined : buildResolvers(baseDoc)),
    [baseDoc],
  );
  const cursorResolvers = useMemo(
    () => (urlProps.cursor ? buildCursorResolvers(baseDoc, urlProps.cursor) : undefined),
    [baseDoc],
  );
  // R1: with `rerender` the parent hands the renderer a NEW `resolvers` object (same functions) on every render.
  const resolvers = scenario === "rerender" && memoResolvers ? { ...memoResolvers } : memoResolvers;
  const [renders, setRenders] = useState(0);
  const [state, setState] = useState<DistillState>(NO_STATE);
  const rendersRef = useRef(0);
  rendersRef.current = renders;
  // oxlint-disable-next-line react/immutability -- e2e harness: publishes a handle on `window` for the tests
  window.__distillParent = {
    rerender: () => setRenders((n) => n + 1),
    setState,
    renders: () => rendersRef.current,
  };
  const controlled = scenario === "controlled";
  return (
    <div style={width ? { width: Number(width) } : undefined}>
      {scenario ? (
        <div
          data-testid="parent-toolbar"
          style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 8 }}
        >
          <button
            type="button"
            data-testid="parent-rerender"
            onClick={() => setRenders((n) => n + 1)}
          >
            parent re-render
          </button>
          <output data-testid="parent-renders">{renders}</output>
          <output data-testid="parent-state">{JSON.stringify(state)}</output>
        </div>
      ) : null}
      <DistillRenderer
        document={doc}
        mode={mode}
        target={target}
        theme={theme}
        {...(resolvers ? { resolvers } : {})}
        {...(csvExport ? { csvExport } : {})}
        {...urlProps.props}
        {...(cursorResolvers ? { cursorResolvers } : {})}
        {...(urlProps.props.editable ? { onBlockEdit } : {})}
        {...(loaded.blocks ? { blocks: loaded.blocks } : {})}
        {...(controlled
          ? {
              state,
              onStateChange: (next: DistillState) => {
                probe.stateChanges.push(next);
                if (!lock) setState(next);
              },
            }
          : {})}
        onReady={({ errors }) => {
          probe.readyCount += 1;
          probe.readyAt ??= performance.now();
          Object.assign(probe, { ready: true, errors });
        }}
        onError={(e) => probe.events.push(e)}
      />
    </div>
  );
}

async function bootstrap(): Promise<Loaded> {
  const loaded: Loaded = {};
  if (scenario) {
    // Loaded on demand so that the plain page does not pull the scenario documents and custom blocks in.
    const [{ e2eBlocks }, { scenarioDoc }] = await Promise.all([
      import("./blocks.tsx"),
      import("./docs.ts"),
    ]);
    loaded.blocks = e2eBlocks;
    loaded.doc = scenarioDoc(scenario, params);
  }
  if (docUrl) {
    const res = await fetch(docUrl);
    if (!res.ok) {
      // fail loudly: a spec sees the error count and the message instead of timing out on a blank page
      probe.errors += 1;
      probe.events.push({ code: "e2e_doc_fetch_failed", status: res.status, url: docUrl });
      document.body.setAttribute("data-e2e-doc-error", `${res.status} ${docUrl}`);
      throw new Error(`e2e: fetching ${docUrl} failed with ${res.status}`);
    }
    loaded.doc = await res.json();
    probe.docAt = performance.now();
  }
  return loaded;
}

const mount = (loaded: Loaded) =>
  createRoot(document.getElementById("root") as HTMLElement).render(
    <StrictMode>
      <App loaded={loaded} />
    </StrictMode>,
  );

// Without scenario / docUrl the page mounts synchronously, exactly as before T2.5.
if (scenario || docUrl) void bootstrap().then(mount);
else mount({});
