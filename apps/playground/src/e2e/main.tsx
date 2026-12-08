// Bare page for e2e (owned by the orchestrator for M1; T1.12 owns the editor UI in src/*.tsx).
// URL parameters:
//   sample=clean/monthly-report   mode=dashboard|report|slides   target=screen|print
//   width=<px> (renderer box width; default full)   rows=<ref total> (default 100000)
//   delay=<ms> (resolver delay, default 0)   theme=default|shadcn
import { DistillRenderer, type Mode, type Resolver, type Target, type Theme } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { StrictMode, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { mockResolver, samples } from "../samples.ts";

declare global {
  interface Window {
    __distill?: { ready: boolean; errors: number; events: unknown[]; resolverCalls: { sourceKey: string; page: number; aborted: boolean }[] };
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
const probe: NonNullable<Window["__distill"]> = { ready: false, errors: 0, events: [], resolverCalls: [] };
window.__distill = probe;

function instrumented(inner: Resolver, sourceKey: string): Resolver {
  return async (q) => {
    const call = { sourceKey, page: q.page, aborted: false };
    probe.resolverCalls.push(call);
    q.signal.addEventListener("abort", () => (call.aborted = true));
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    return inner(q);
  };
}

function App() {
  const doc = samples[name];
  const resolvers = useMemo(() => {
    const out: Record<string, Resolver> = {};
    const datasets = (doc as { datasets?: Record<string, { type?: string; sourceKey?: string; columns?: never[] }> }).datasets ?? {};
    for (const ds of Object.values(datasets)) {
      if (ds.type === "ref" && ds.sourceKey) out[ds.sourceKey] = instrumented(mockResolver(ds.columns ?? [], rows), ds.sourceKey);
    }
    return out;
  }, [doc]);
  return (
    <div style={width ? { width: Number(width) } : undefined}>
      <DistillRenderer
        document={doc}
        mode={mode}
        target={target}
        theme={theme}
        resolvers={resolvers}
        onReady={({ errors }) => Object.assign(probe, { ready: true, errors })}
        onError={(e) => probe.events.push(e)}
      />
    </div>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
