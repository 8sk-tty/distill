// Stage 0 scaffold. Owner from stage 1: T1.12 (editor, diagnostics, strict toggle, width switch).
// URL parameters used by e2e: ?sample=clean/monthly-report&mode=dashboard
import { DistillRenderer, type Mode, type Resolver } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { StrictMode, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { mockResolver, samples } from "./samples.ts";

function resolversFor(doc: unknown): Record<string, Resolver> {
  const out: Record<string, Resolver> = {};
  const datasets = (doc as { datasets?: Record<string, { type?: string; sourceKey?: string; columns?: never[] }> }).datasets ?? {};
  for (const ds of Object.values(datasets)) if (ds.type === "ref" && ds.sourceKey) out[ds.sourceKey] = mockResolver(ds.columns ?? []);
  return out;
}

function App() {
  const params = new URLSearchParams(location.search);
  const name = params.get("sample") ?? "clean/monthly-report";
  const mode = (params.get("mode") ?? "dashboard") as Mode;
  const doc = samples[name];
  const resolvers = useMemo(() => resolversFor(doc), [doc]);
  return (
    <main style={{ padding: 16 }}>
      <nav>
        {Object.keys(samples).map((s) => (
          <a key={s} href={`?sample=${s}&mode=${mode}`} style={{ marginRight: 8 }}>
            {s}
          </a>
        ))}
      </nav>
      <DistillRenderer document={doc} mode={mode} resolvers={resolvers} />
    </main>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
