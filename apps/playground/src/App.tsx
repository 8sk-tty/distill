import {
  DistillRenderer,
  VERSION,
  type CursorResolver,
  type DistillErrorEvent,
  type Mode,
  type Resolver,
} from "@8sk-tty/distill";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyze, validate } from "./analyze.ts";
import { CsvImport } from "./csv/CsvImport.tsx";
import { ParseErrors, RendererDiagnostics, SchemaDiagnostics } from "./diagnostics.tsx";
import { mockCursorResolver } from "./mock-cursor.ts";
import { mockUrlProps } from "./mock-url.ts";
import { lineColumn, type Range } from "./position.ts";
import { refColumnsBySourceKey } from "./ref-columns.ts";
import { entriesFromEvent, mergeEntries, type RendererEntry } from "./renderer-events.ts";
import { mockResolver, mockRowAt, samples } from "./samples.ts";
import {
  MODES,
  PRESETS,
  readUrlState,
  WIDTHS,
  writeUrlState,
  type Preset,
  type Width,
} from "./url-state.ts";

const DEBOUNCE_MS = 200;
/** Must match `line-height` of `.pg-editor` (used to scroll a jump target into view). */
const LINE_HEIGHT_PX = 18;

const sampleNames = Object.keys(samples).sort();
const toText = (name: string) => JSON.stringify(samples[name], null, 2);

/** Rows a `paging: "cursor"` dataset serves in the preview (a print reads them all, so fewer than `mockResolver`'s). */
const CURSOR_ROWS = 1_000;

/** One mock resolver per sourceKey, served from the ref datasets' own column definitions (cursor datasets aside). */
function resolversFor(doc: unknown): Record<string, Resolver> {
  // fromEntries defines own properties, so a sourceKey like "__proto__" is a key, not the prototype setter.
  return Object.fromEntries(
    Array.from(refColumnsBySourceKey(doc), ([sourceKey, columns]) => [
      sourceKey,
      mockResolver(columns),
    ]),
  );
}

/** One mock cursor resolver per sourceKey of the `paging: "cursor"` datasets. */
function cursorResolversFor(doc: unknown): Record<string, CursorResolver> {
  return Object.fromEntries(
    Array.from(refColumnsBySourceKey(doc, { cursor: true }), ([sourceKey, columns]) => [
      sourceKey,
      mockCursorResolver(mockRowAt(columns), CURSOR_ROWS),
    ]),
  );
}

export function App() {
  const [initial] = useState(() => readUrlState(location.search, sampleNames));
  const [sample, setSample] = useState(initial.sample);
  const [mode, setMode] = useState<Mode>(initial.mode);
  const [width, setWidth] = useState<Width | null>(initial.width);
  const [strict, setStrict] = useState(initial.strict);
  const [palette, setPalette] = useState<Preset | null>(initial.palette);
  const [printPalette, setPrintPalette] = useState<Preset | null>(initial.printPalette);
  const [text, setText] = useState(() => toText(initial.sample));
  // `committed` follows `text` after a pause, so typing does not re-parse and re-render on every key.
  const [committed, setCommitted] = useState(text);
  const editorRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (text === committed) return;
    const t = setTimeout(() => setCommitted(text), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [text, committed]);

  useEffect(
    () => writeUrlState({ sample, mode, width, strict, palette, printPalette }),
    [sample, mode, width, strict, palette, printPalette],
  );

  const analysis = useMemo(() => analyze(committed), [committed]);

  // The preview keeps the last valid document while the text is malformed. `last.value` changes
  // identity only when a new valid text arrives, so the renderer re-validates only then.
  const [last, setLast] = useState<{ source: typeof analysis; value: unknown } | undefined>(() =>
    analysis.ok ? { source: analysis, value: analysis.value } : undefined,
  );
  if (analysis.ok && last?.source !== analysis)
    setLast({ source: analysis, value: analysis.value });

  const schema = useMemo(() => (analysis.ok ? validate(analysis, strict) : []), [analysis, strict]);
  const resolvers = useMemo(() => resolversFor(last?.value), [last]);
  const cursorResolvers = useMemo(() => cursorResolversFor(last?.value), [last]);
  const urlProps = useMemo(() => mockUrlProps(last?.value), [last]);

  // Renderer events belong to one (document, mode). Reset while rendering, so that events the new
  // renderer emits in its effects after this commit are kept.
  const [entries, setEntries] = useState<readonly RendererEntry[]>([]);
  const [scope, setScope] = useState({ last, mode });
  if (scope.last !== last || scope.mode !== mode) {
    setScope({ last, mode });
    setEntries([]);
  }
  const onError = useCallback((event: DistillErrorEvent) => {
    const incoming = entriesFromEvent(event);
    if (incoming.length === 0) return;
    setEntries((prev) => mergeEntries(prev, incoming));
  }, []);

  // A jump selects exactly the range its list item was drawn from, and only while the editor still
  // holds the committed text that range belongs to. If the text changed, flush the debounce so the
  // lists refresh, and do not jump.
  const onJump = useCallback(
    (range: Range) => {
      const el = editorRef.current;
      if (!el) return;
      if (el.value !== committed) {
        setCommitted(el.value);
        return;
      }
      el.focus();
      el.setSelectionRange(range.offset, range.offset + range.length);
      el.scrollTop = Math.max(0, (lineColumn(el.value, range.offset).line - 3) * LINE_HEIGHT_PX);
    },
    [committed],
  );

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
          <select
            data-testid="sample-picker"
            value={sample}
            onChange={(e) => loadSample(e.target.value)}
          >
            {["clean", "compat", "reserved", "edge"].map((group) => (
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
          <select
            data-testid="mode-select"
            value={mode}
            onChange={(e) => setMode(e.target.value as Mode)}
          >
            {MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label>
          Width
          <select
            data-testid="width-select"
            value={width === null ? "full" : String(width)}
            onChange={(e) =>
              setWidth(e.target.value === "full" ? null : (Number(e.target.value) as Width))
            }
          >
            {WIDTHS.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
            <option value="full">full</option>
          </select>
        </label>
        <label>
          Palette
          <select
            data-testid="palette-select"
            value={palette ?? ""}
            onChange={(e) => setPalette(PRESETS.find((n) => n === e.target.value) ?? null)}
          >
            <option value="">not set</option>
            {PRESETS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Print palette
          <select
            data-testid="print-palette-select"
            value={printPalette ?? ""}
            onChange={(e) => setPrintPalette(PRESETS.find((n) => n === e.target.value) ?? null)}
          >
            <option value="">not set</option>
            {PRESETS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="pg-check">
          <input
            data-testid="strict-toggle"
            type="checkbox"
            checked={strict}
            onChange={(e) => setStrict(e.target.checked)}
          />
          Strict
        </label>
        <span className="pg-version">renderer {VERSION}</span>
      </header>

      <main className="pg-main">
        <div className="pg-left" data-testid="pane-left">
          <CsvImport
            text={text}
            onImport={(next) => {
              setText(next);
              setCommitted(next);
            }}
          />
          <label className="pg-editor-label" htmlFor="pg-editor">
            Document JSON
          </label>
          <textarea
            id="pg-editor"
            ref={editorRef}
            data-testid="json-editor"
            className="pg-editor"
            spellCheck={false}
            wrap="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- markup is frozen (tests and baselines select `role="status"`); `<output>` would change the element */}
          <p role="status" className="pg-status" data-ok={analysis.ok}>
            {status}
          </p>
          <ParseErrors errors={analysis.ok ? [] : analysis.errors} onJump={onJump} />
          <SchemaDiagnostics items={schema} skipped={!analysis.ok} onJump={onJump} />
          <RendererDiagnostics entries={entries} />
        </div>

        <div className="pg-right" data-testid="pane-right">
          <div className="pg-scroll">
            <div
              data-testid="preview"
              className="pg-preview"
              data-stale={!analysis.ok}
              style={{ width: width ?? "100%" }}
            >
              {last === undefined ? (
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- markup is frozen (tests and baselines select `role="status"`); `<output>` would change the element
                <p role="status" className="pg-empty">
                  Nothing to preview yet: fix the JSON syntax errors.
                </p>
              ) : (
                <>
                  {!analysis.ok && (
                    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- markup is frozen (tests and baselines select `role="status"`); `<output>` would change the element
                    <p role="status" className="pg-stale">
                      last valid
                    </p>
                  )}
                  <div className={analysis.ok ? undefined : "pg-dim"}>
                    <DistillRenderer
                      document={last.value}
                      mode={mode}
                      resolvers={resolvers}
                      cursorResolvers={cursorResolvers}
                      showClaimWarnings
                      {...(palette !== null && { palette })}
                      {...(printPalette !== null && { printPalette })}
                      {...urlProps}
                      onError={onError}
                    />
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
