// Bare page for e2e (owned by the orchestrator for M1; T1.12 owns the editor UI in src/*.tsx).
// URL parameters:
//   sample=clean/monthly-report   mode=dashboard|report|slides   target=screen|print
//   className=<name> passed to DistillRenderer (a host class on the root)
//   width=<px> (renderer box width; default full)   rows=<ref total> (default 100000)
//   delay=<ms> (resolver delay, default 0)   theme=default|shadcn
//   blockClick=1      passes an onBlockClick handler (rows and KPI items become focusable and pressable)
//   imageOrigins=<origin>  an entry of the Renderer's imageOrigins; repeat it for more (default: none)
// T2.5 additions (all optional; without them the page is unchanged):
//   scenario=<name>   a document and a parent behaviour from docs.ts / below:
//                     shared-source | proto-key (key=<sourceKey>) | missing-resolver | missing-resolver-proto | throwing-block |
//                     async-block | hidden-blocks | timezone | controlled | rerender
//                     (custom blocks e2e-throws / e2e-never-settles are registered for every scenario)
//   readyTimeout=<ms> passed to DistillRenderer
//   failResolvers=1   every page resolver rejects
//   failPage=<n>      every page resolver rejects page n (0-based) and answers the others
//   noResolvers=1     register no resolver at all (implied by missing-resolver; missing-resolver-proto passes a plain {})
//   heatmapAdapter=1  register a chart adapter for heatmap that needs resolved colours (none is built in yet)
//   lock=1            (controlled) the parent ignores onStateChange, so the UI cannot change the state
//   resetSlide=1      (controlled) the parent answers a switch pick with `slide: 0`
//   blockClick=1      passes `onBlockClick`; window.__distillParent.setBlockClick(on) gives or takes it later
//   shadow=1          mount inside an open shadow root on #root (document styles do not reach it);
//                     shadow=styled moves the page's stylesheets into that root, as a host that supports it would
//   docUrl=<url>      fetch the document from this URL (perf specs serve it with page.route)
//   resolver=filtering  the page resolvers apply the `in` filters over twelve fixed orders (filtering-resolver.ts)
// M3 (v0.3) additions, parsed by url-props.ts (the unit test lists every value):
//   palette= colorScheme= dir= density= editable=1 reviewBadge=1   passed to DistillRenderer when the value is valid; an invalid value is
//                       dropped (the prop is left out, so the Renderer's default applies)
//   hiddenSeries=<json> openSections=<json>                         the initial `defaultState` (same shapes as manifest `props` state);
//                       invalid JSON or entries of the wrong shape are dropped. With scenario=controlled the parent's state starts from it
//                       and `defaultState` is not passed
//   cursor=paged|no-total   (1 = paged) serve `paging: "cursor"` datasets from e2e/fixtures/resolver.ts; no-total leaves `total` out.
//   cursorSizes=37,0,250  with cursor=: rows per response, in a cycle (url-props.ts)
//   cursorChange=1        with cursorSizes=: one response read again holds a row less (url-props.ts)
//                       Both fill window.__distill.cursorQueries (each query, by sourceKey); any other value means no cursor resolver
//   sample=<name>       any sample, also one the manifest marks `pending` (the playground's own list hides those)
//   editable=1          also passes an `onBlockEdit` host that applies the edit with applyBlockEdit (window.__distill.edits logs each one);
//                       editFail=1 makes it reject, editDelayMs=<ms> makes it answer late
// The parent exposes `window.__distillParent` (rerender / setState / renders) and, for scenarios, a toolbar
// with data-testid parent-rerender / parent-renders / parent-state.
import {
  type ChartAdapter,
  DistillRenderer,
  type DistillHandle,
  type DistillState,
  type Mode,
  type Resolver,
  type Target,
  type Theme,
} from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import type { Column } from "@8sk-tty/distill-schema";
import { StrictMode, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { RecordedCursorQuery } from "../../../../e2e/fixtures/resolver.ts";
import { mockUrlProps } from "../mock-url.ts";
import { allSamples, mockResolver, mockRows } from "../samples.ts";
import type { e2eBlocks as E2eBlocks } from "./blocks.tsx";
import { fakeAdapters, useSwappableAdapters } from "./chart-adapter-fixture.tsx";
import { buildCursorResolvers } from "./cursor-fixture.ts";
import { type EditRecord, makeEditHost } from "./edit-host.ts";
import { filteringResolver } from "./filtering-resolver.ts";
import { type CursorFixture, controlledProps, NO_STATE, readUrlProps } from "./url-props.ts";

declare global {
  interface Window {
    __distill?: {
      ready: boolean;
      errors: number;
      events: unknown[];
      /**
       * Every resolver call. A cursor resolver call (cursor=) has no page: its `page` is -1 and `cursor` is the cursor
       * it carried (null on the first page). `aborted` turns true when the Renderer aborts the call.
       */
      resolverCalls: {
        sourceKey: string;
        page: number;
        aborted: boolean;
        cursor?: string | null;
      }[];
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
      /** Every query of the cursor resolver (cursor=paged or no-total), by sourceKey, in call order. */
      cursorQueries: Record<string, RecordedCursorQuery[]>;
      /** Every edit the onBlockEdit host (editable=1) received; `ok` is false when it rejected. */
      edits: EditRecord[];
      // Additive (M4)
      /** Every value `onPresentingChange` reported, in order. */
      presentingChanges: boolean[];
    };
    __distillParent?: {
      startPresenting(): Promise<void> | undefined;
      stopPresenting(): void;
      rerender(): void;
      setState(state: DistillState): void;
      renders(): number;
      goToSlide(index: number): void;
      setBlockClick(on: boolean): void;
      print(): Promise<void> | undefined;
    };
  }
}

const params = new URLSearchParams(location.search);
const name = params.get("sample") ?? "clean/monthly-report";
const mode = (params.get("mode") ?? "dashboard") as Mode;
const target = (params.get("target") ?? "screen") as Target;
const theme = (params.get("theme") ?? "default") as Theme;
const width = params.get("width");
const className = params.get("className");
const rows = Number(params.get("rows") ?? 100_000);
const delay = Number(params.get("delay") ?? 0);
const scenario = params.get("scenario");
const noResolvers = params.get("noResolvers") === "1" || scenario === "missing-resolver";
// missing-resolver-proto hands the renderer a plain `{}` (what an app writes), with no resolver for "toString".
const emptyPlainResolvers = scenario === "missing-resolver-proto";
const lock = params.get("lock") === "1";
const resetSlide = params.get("resetSlide") === "1";
function Heatmap(box: { width: number; height: number; onSettled(status: "success"): void }) {
  const { onSettled } = box;
  useEffect(() => onSettled("success"), [onSettled]);
  return <div data-e2e-heatmap="" style={{ width: box.width, height: box.height }} />;
}
const adapters: readonly ChartAdapter[] = [
  // fakeAdapter=svg|canvas|throw|unsupported (chart-adapter-fixture.tsx)
  ...fakeAdapters(params.get("fakeAdapter")),
  ...(params.get("heatmapAdapter") === "1"
    ? [
        {
          name: "e2e-heatmap",
          supports: (type: string) => type === "heatmap",
          needsResolvedColor: true,
          component: Heatmap,
        },
      ]
    : []),
];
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
  // no prototype: a sourceKey such as `__proto__` is a plain key
  cursorQueries: Object.create(null) as Record<string, RecordedCursorQuery[]>,
  edits: [],
  presentingChanges: [],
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

const failResolvers = params.get("failResolvers") === "1";
const readyTimeout = params.has("readyTimeout") ? Number(params.get("readyTimeout")) : undefined;
const failPage = params.has("failPage") ? Number(params.get("failPage")) : undefined;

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
    // A spec sets `window.__distillHeal` to let the next call succeed.
    if (failResolvers && !(window as { __distillHeal?: boolean }).__distillHeal)
      throw new Error("e2e: resolver fails");
    // A spec sets `window.__distillNoRows` to get an answer of no rows (the mock ignores filters).
    if ((window as { __distillNoRows?: boolean }).__distillNoRows) return { rows: [], total: 0 };
    if (q.page === failPage) throw new Error("e2e: resolver fails on this page");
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
    out[sourceKey] = instrumented(
      params.get("resolver") === "filtering" ? filteringResolver : mockResolver(columns, rows),
      sourceKey,
    );
  return out;
}

/** The `cursor=` fixture (cursor-fixture.ts) for every `paging: "cursor"` dataset; each logs into `probe.cursorQueries`. */
function buildCursor(doc: unknown, fixture: CursorFixture) {
  return buildCursorResolvers(refColumns(doc, true), (columns) => mockRows(columns, rows), {
    withTotal: fixture === "paged",
    delayMs: delay,
    sizes: urlProps.cursorSizes,
    changeOnce: urlProps.cursorChange,
    log: probe.cursorQueries,
    track(q) {
      const call = { sourceKey: q.sourceKey, page: -1, aborted: false, cursor: q.cursor ?? null };
      probe.resolverCalls.push(call);
      probe.resolverQueries.push({
        sort: q.sort ?? null,
        purpose: q.purpose,
        filters: q.filters ?? null,
      });
      if (q.signal.aborted) call.aborted = true;
      else q.signal.addEventListener("abort", () => (call.aborted = true), { once: true });
    },
  });
}

/** What the optional URL parameters load before the first render (nothing for the plain page). */
type Loaded = { doc?: unknown; blocks?: typeof E2eBlocks };

function App({ loaded }: { loaded: Loaded }) {
  // allSamples: a sample still marked `pending` in the manifest opens by name here (the playground's list hides it)
  const baseDoc =
    loaded.doc ??
    (scenario === "rerender" ? allSamples["clean/monthly-report"] : undefined) ??
    allSamples[name];
  // An applied edit replaces the shown document; the resolvers only depend on the datasets, which an edit leaves alone.
  const [edited, setEdited] = useState<unknown>(undefined);
  const doc = edited ?? baseDoc;
  const docRef = useRef(doc);
  docRef.current = doc;
  // The host moves docRef to the edited document at once (React re-renders later), so overlapping edits do not drop one.
  const onBlockEdit = useMemo(
    () =>
      makeEditHost({
        shown: docRef,
        onApplied: setEdited,
        delayMs: urlProps.editDelayMs,
        fail: urlProps.editFail,
        log: probe.edits,
      }),
    [],
  );
  const memoResolvers = useMemo(
    () => (emptyPlainResolvers ? {} : noResolvers ? undefined : buildResolvers(baseDoc)),
    [baseDoc],
  );
  // A page that opens a sample with a `paging: "cursor"` dataset needs `cursor=paged` (e2eUrl extra); without it the
  // Renderer reports `resolver_missing` for that dataset. Each cursor call is logged in `probe.cursorQueries` and
  // counted in `resolverCalls` / `resolverQueries` (see `buildCursor`).
  const cursorResolvers = useMemo(
    () => (urlProps.cursor ? buildCursor(baseDoc, urlProps.cursor) : undefined),
    [baseDoc],
  );
  // `url` datasets get generated rows (mock-url.ts); the scenario props below may override them.
  const mockUrl = useMemo(() => mockUrlProps(baseDoc), [baseDoc]);
  // R1: with `rerender` the parent hands the renderer a NEW `resolvers` object (same functions) on every render.
  const resolvers = scenario === "rerender" && memoResolvers ? { ...memoResolvers } : memoResolvers;
  const [renders, setRenders] = useState(0);
  const controlled = scenario === "controlled";
  // A controlled parent owns the state: the URL's `defaultState` seeds it instead of going to the Renderer next to `state`.
  const { props: rendererProps, initialState } = controlled
    ? controlledProps(urlProps.props)
    : { props: urlProps.props, initialState: NO_STATE };
  const [state, setState] = useState<DistillState>(initialState);
  const [clickable, setClickable] = useState(params.get("blockClick") === "1");
  const rendersRef = useRef(0);
  rendersRef.current = renders;
  const handle = useRef<DistillHandle>(null);
  const chartAdapters = useSwappableAdapters(adapters);
  // oxlint-disable-next-line react/immutability -- e2e harness: publishes a handle on `window` for the tests
  window.__distillParent = {
    startPresenting: () => handle.current?.startPresenting(),
    stopPresenting: () => handle.current?.stopPresenting(),
    print: () => handle.current?.print(),
    goToSlide: (index: number) => handle.current?.goToSlide(index),
    rerender: () => setRenders((n) => n + 1),
    setState,
    setBlockClick: setClickable,
    renders: () => rendersRef.current,
  };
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
        {...(readyTimeout === undefined ? {} : { readyTimeout })}
        ref={handle}
        onPresentingChange={(presenting) => probe.presentingChanges.push(presenting)}
        document={doc}
        mode={mode}
        target={target}
        theme={theme}
        {...(params.get("blockClick") === "1" ? { onBlockClick: () => {} } : {})}
        {...(className ? { className } : {})}
        {...(params.has("imageOrigins") ? { imageOrigins: params.getAll("imageOrigins") } : {})}
        {...mockUrl}
        {...(resolvers ? { resolvers } : {})}
        {...(csvExport ? { csvExport } : {})}
        {...rendererProps}
        {...(cursorResolvers ? { cursorResolvers } : {})}
        {...(urlProps.props.editable ? { onBlockEdit } : {})}
        {...(loaded.blocks ? { blocks: loaded.blocks } : {})}
        {...(controlled
          ? {
              state,
              onStateChange: (next: DistillState) => {
                probe.stateChanges.push(next);
                if (lock) return;
                const picked = JSON.stringify(next.switch) !== JSON.stringify(state.switch);
                setState(resetSlide && picked ? { ...next, slide: 0 } : next);
              },
            }
          : {})}
        onReady={({ errors }) => {
          probe.readyCount += 1;
          probe.readyAt ??= performance.now();
          Object.assign(probe, { ready: true, errors });
        }}
        onError={(e) => probe.events.push(e)}
        chartAdapters={chartAdapters}
        {...(clickable ? { onBlockClick: () => {} } : {})}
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

function container(): HTMLElement {
  const root = document.getElementById("root") as HTMLElement;
  const shadow = params.get("shadow");
  if (shadow !== "1" && shadow !== "styled") return root;
  const inner = document.createElement("div");
  const scope = root.attachShadow({ mode: "open" });
  scope.append(inner);
  if (shadow === "styled") {
    const sheet = new CSSStyleSheet();
    const own = Array.from(document.styleSheets);
    sheet.replaceSync(own.flatMap((s) => Array.from(s.cssRules, (r) => r.cssText)).join("\n"));
    scope.adoptedStyleSheets = [sheet];
    for (const s of own) (s.ownerNode as Element | null)?.remove();
  }
  return inner;
}

const mount = (loaded: Loaded) =>
  createRoot(container()).render(
    <StrictMode>
      <App loaded={loaded} />
    </StrictMode>,
  );

// Without scenario / docUrl the page mounts synchronously, exactly as before T2.5.
if (scenario || docUrl) void bootstrap().then(mount);
else mount({});
