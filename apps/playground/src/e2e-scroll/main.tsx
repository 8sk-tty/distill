// Host page with a real scroll container for the table's `scrollElement` (stage1-blocks-table.spec.ts).
// The renderer sits inside a fixed-height, overflow:auto <div>. Like a host that keeps the element in state
// from a callback ref, the page passes `scrollElement={null}` ("not attached yet") on the first render and
// the element itself when the spec calls `window.__attachScroll()` (it must be within the table's 1 s grace
// period, which starts when the first page of data has arrived and the table would show virtual rows (narrow
// tier), not at first render; until then it shows its loading placeholder), without remounting.
// `window.__update({ document?, density? })` swaps either in one render.
// URL parameters: pending=<sourceKey whose resolver never answers>   sample=clean/ref-table   docUrl=<document served by the spec, in place of `sample`>   rows=<ref total, default 100000>   viewportHeight=<container height px, default 500>   wrapper=contents (a `display: contents` <div> around the renderer)
import { DistillRenderer, type Resolver } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import type { Column } from "@8sk-tty/distill-schema";
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { mockResolver, samples } from "../samples.ts";

const params = new URLSearchParams(location.search);
const name = params.get("sample") ?? "clean/ref-table";
const rows = Number(params.get("rows") ?? 100_000);
const viewportHeight = Number(params.get("viewportHeight") ?? 500);

const docUrl = params.get("docUrl");
const doc = docUrl ? await (await fetch(docUrl)).json() : samples[name];
// A bad URL must show up as a message in the page (and the console), not as a blank page the spec times out on.
const problem = !doc
  ? `unknown sample "${name}" (known: ${Object.keys(samples)
      .filter((key) => key.startsWith("clean/"))
      .join(", ")})`
  : !Number.isFinite(rows) || !Number.isFinite(viewportHeight)
    ? `unparsable number in the URL: rows=${params.get("rows")} viewportHeight=${params.get("viewportHeight")}`
    : undefined;
if (problem) console.error(`e2e-scroll: ${problem}`);
type RefDataset = { type?: string; sourceKey?: string; columns?: Column[] };
const resolvers: Record<string, Resolver> = {};
for (const ds of Object.values(
  ((doc ?? {}) as { datasets?: Record<string, RefDataset> }).datasets ?? {},
)) {
  if (ds.type === "ref" && ds.sourceKey && !(ds.sourceKey in resolvers)) {
    const inner = mockResolver(ds.columns ?? [], rows);
    // counts finished resolver calls, so the spec can tell "still loading" from "data in, waiting for the scroll element"
    resolvers[ds.sourceKey] = async (query) => {
      if (params.get("pending") === ds.sourceKey) await new Promise(() => {});
      const result = await inner(query);
      window.__resolved = (window.__resolved ?? 0) + 1;
      return result;
    };
  }
}

declare global {
  interface Window {
    /** Hands the host container to the renderer as `scrollElement` (it was `null` until now). */
    __attachScroll?: () => void;
    __update?: (next: { document?: unknown; density?: "comfortable" | "compact" }) => void;
    /** Number of resolver calls that have returned. */
    __resolved?: number;
  }
}

function App() {
  if (problem)
    return (
      <p role="alert" data-testid="e2e-scroll-error">
        e2e-scroll: {problem}
      </p>
    );
  return <Host />;
}

function Host() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [scrollElement, setScrollElement] = useState<HTMLElement | null>(null);
  const [shown, setShown] = useState<{ document: typeof doc; density?: "comfortable" | "compact" }>(
    {
      document: doc,
    },
  );
  useEffect(() => {
    window.__update = (next) => setShown((prev) => ({ ...prev, ...next }));
    window.__attachScroll = () => setScrollElement(hostRef.current);
  }, []);
  const renderer = (
    <DistillRenderer
      document={shown.document}
      {...(shown.density ? { density: shown.density } : {})}
      mode="dashboard"
      resolvers={resolvers}
      scrollElement={scrollElement}
    />
  );
  return (
    <div
      ref={hostRef}
      data-testid="host-scroller"
      style={{ width: 390, height: viewportHeight, overflow: "auto" }}
    >
      {params.get("wrapper") === "contents" ? (
        <div style={{ display: "contents" }}>{renderer}</div>
      ) : (
        renderer
      )}
    </div>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
