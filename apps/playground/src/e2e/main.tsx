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
// The parent exposes `window.__distillParent` (rerender / setState / renders) and, for scenarios, a toolbar
// with data-testid parent-rerender / parent-renders / parent-state.
import {
  DistillRenderer,
  type DistillState,
  type Mode,
  type Resolver,
  type Target,
  type Theme,
} from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import type { Column } from "@8sk-tty/distill-schema";
import { StrictMode, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { mockResolver, samples } from "../samples.ts";
import type { e2eBlocks as E2eBlocks } from "./blocks.tsx";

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

type RefDataset = { type?: string; sourceKey?: string; columns?: Column[] };

/**
 * One resolver per sourceKey. Datasets that share a sourceKey share the resolver (resolvers are keyed by
 * sourceKey in the API), so it serves the union of their columns (the first definition of a key wins) and is
 * wrapped once. The map has no prototype: a sourceKey such as `__proto__` or `toString` is a plain key.
 */
function buildResolvers(doc: unknown): Record<string, Resolver> {
  const columnsByKey = new Map<string, Map<string, Column>>();
  const datasets = (doc as { datasets?: Record<string, RefDataset> } | undefined)?.datasets ?? {};
  for (const ds of Object.values(datasets)) {
    if (ds.type !== "ref" || !ds.sourceKey) continue;
    const columns = columnsByKey.get(ds.sourceKey) ?? new Map<string, Column>();
    for (const c of ds.columns ?? []) if (!columns.has(c.key)) columns.set(c.key, c);
    columnsByKey.set(ds.sourceKey, columns);
  }
  const out = Object.create(null) as Record<string, Resolver>;
  for (const [sourceKey, columns] of columnsByKey)
    out[sourceKey] = instrumented(mockResolver([...columns.values()], rows), sourceKey);
  return out;
}

const NO_STATE: DistillState = { switch: {}, sort: {} };

/** What the optional URL parameters load before the first render (nothing for the plain page). */
type Loaded = { doc?: unknown; blocks?: typeof E2eBlocks };

function App({ loaded }: { loaded: Loaded }) {
  const doc =
    loaded.doc ??
    (scenario === "rerender" ? samples["clean/monthly-report"] : undefined) ??
    samples[name];
  const memoResolvers = useMemo(
    () => (emptyPlainResolvers ? {} : noResolvers ? undefined : buildResolvers(doc)),
    [doc],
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
