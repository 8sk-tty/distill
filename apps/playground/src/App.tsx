import { DistillRenderer, VERSION, type Column, type DistillErrorEvent, type Mode, type Resolver } from "@8sk-tty/distill";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyze, validate } from "./analyze.ts";
import { ParseErrors, RendererDiagnostics, SchemaDiagnostics } from "./diagnostics.tsx";
import type { Range } from "./position.ts";
import { entriesFromEvent, type RendererEntry } from "./renderer-events.ts";
import { mockResolver, samples } from "./samples.ts";
import { MODES, readUrlState, WIDTHS, writeUrlState, type Width } from "./url-state.ts";

const DEBOUNCE_MS = 200;
/** Must match `line-height` of `.pg-editor` (used to scroll a jump target into view). */
const LINE_HEIGHT_PX = 18;

const sampleNames = Object.keys(samples).sort();
const toText = (name: string) => JSON.stringify(samples[name], null, 2);

interface RefDataset {
  type?: unknown;
  sourceKey?: unknown;
  columns?: unknown;
}

/** One mock resolver per ref dataset, served from the dataset's own column definitions. */
function resolversFor(doc: unknown): Record<string, Resolver> {
  const out: Record<string, Resolver> = {};
  const datasets = (doc as { datasets?: unknown } | null)?.datasets;
  if (typeof datasets !== "object" || datasets === null) return out;
  for (const ds of Object.values(datasets as Record<string, RefDataset | null>)) {
    if (ds?.type !== "ref" || typeof ds.sourceKey !== "string" || !Array.isArray(ds.columns)) continue;
    const columns = ds.columns.filter((c): c is Column => typeof c === "object" && c !== null && typeof (c as { key?: unknown }).key === "string");
    out[ds.sourceKey] = mockResolver(columns);
  }
  return out;
}

export function App() {
  const [initial] = useState(() => readUrlState(location.search, sampleNames));
  const [sample, setSample] = useState(initial.sample);
  const [mode, setMode] = useState<Mode>(initial.mode);
  const [width, setWidth] = useState<Width | null>(initial.width);
  const [strict, setStrict] = useState(initial.strict);
  const [text, setText] = useState(() => toText(initial.sample));
  // `committed` follows `text` after a pause, so typing does not re-parse and re-render on every key.
  const [committed, setCommitted] = useState(text);
  const editorRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (text === committed) return;
    const t = setTimeout(() => setCommitted(text), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [text, committed]);

  useEffect(() => writeUrlState({ sample, mode, width, strict }), [sample, mode, width, strict]);

  const analysis = useMemo(() => analyze(committed), [committed]);

  // The preview keeps the last valid document while the text is malformed. `last.value` changes
  // identity only when a new valid text arrives, so the renderer re-validates only then.
  const [last, setLast] = useState<{ source: typeof analysis; value: unknown } | undefined>(() => (analysis.ok ? { source: analysis, value: analysis.value } : undefined));
  if (analysis.ok && last?.source !== analysis) setLast({ source: analysis, value: analysis.value });

  const schema = useMemo(() => (analysis.ok ? validate(analysis, strict) : []), [analysis, strict]);
  const resolvers = useMemo(() => resolversFor(last?.value), [last]);

  // Renderer events belong to one (document, mode). Reset while rendering, so that events the new
  // renderer emits in its effects after this commit are kept.
  const [entries, setEntries] = useState<RendererEntry[]>([]);
  const [scope, setScope] = useState({ last, mode });
  if (scope.last !== last || scope.mode !== mode) {
    setScope({ last, mode });
    setEntries([]);
  }
  const onError = useCallback((event: DistillErrorEvent) => {
    const incoming = entriesFromEvent(event);
    if (incoming.length === 0) return;
    setEntries((prev) => [...prev, ...incoming.filter((e) => !prev.some((p) => p.id === e.id))]);
  }, []);

  const jump = useCallback((range: Range, line: number) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(range.offset, range.offset + range.length);
    el.scrollTop = Math.max(0, (line - 3) * LINE_HEIGHT_PX);
  }, []);

  const loadSample = (name: string) => {
    const next = toText(name);
    setSample(name);
    setText(next);
    setCommitted(next);
  };

  const status = analysis.ok
    ? `Valid JSON · ${schema.length} schema diagnostic${schema.length === 1 ? "" : "s"}${strict ? " (strict)" : ""}`
    : `Malformed JSON · ${analysis.errors.length} error${analysis.errors.length === 1 ? "" : "s"} · preview shows the last valid document`;

  return (
    <div className="pg-app">
      <header className="pg-header">
        <h1>Distill Playground</h1>
        <label>
          Sample
          <select data-testid="sample-picker" value={sample} onChange={(e) => loadSample(e.target.value)}>
            {["clean", "compat", "reserved"].map((group) => (
              <optgroup key={group} label={group}>
                {sampleNames
                  .filter((n) => n.startsWith(`${group}/`))
                  .map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          Mode
          <select data-testid="mode-select" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
            {MODES.map((m) => (
              <option key={m} value={m}>
                {m === "slides" ? "slides (reserved)" : m}
              </option>
            ))}
          </select>
        </label>
        <label>
          Width
          <select data-testid="width-select" value={width === null ? "full" : String(width)} onChange={(e) => setWidth(e.target.value === "full" ? null : (Number(e.target.value) as Width))}>
            {WIDTHS.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
            <option value="full">full</option>
          </select>
        </label>
        <label className="pg-check">
          <input data-testid="strict-toggle" type="checkbox" checked={strict} onChange={(e) => setStrict(e.target.checked)} />
          Strict
        </label>
        <span className="pg-version">renderer {VERSION}</span>
      </header>

      <main className="pg-main">
        <div className="pg-left">
          <label className="pg-editor-label" htmlFor="pg-editor">
            Document JSON
          </label>
          <textarea id="pg-editor" ref={editorRef} data-testid="json-editor" className="pg-editor" spellCheck={false} wrap="off" value={text} onChange={(e) => setText(e.target.value)} />
          <p role="status" className="pg-status" data-ok={analysis.ok}>
            {status}
          </p>
          <ParseErrors errors={analysis.ok ? [] : analysis.errors} onJump={jump} />
          <SchemaDiagnostics items={schema} skipped={!analysis.ok} onJump={jump} />
          <RendererDiagnostics entries={entries} />
        </div>

        <div className="pg-right">
          <div className="pg-scroll">
            <div data-testid="preview" className="pg-preview" data-stale={!analysis.ok} style={{ width: width ?? "100%" }}>
              {last === undefined ? (
                <p role="status" className="pg-empty">
                  Nothing to preview yet: fix the JSON syntax errors.
                </p>
              ) : (
                <>
                  {!analysis.ok && (
                    <p role="status" className="pg-stale">
                      last valid
                    </p>
                  )}
                  <div className={analysis.ok ? undefined : "pg-dim"}>
                    <DistillRenderer document={last.value} mode={mode} resolvers={resolvers} onError={onError} />
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
