// Three labelled groups next to the editor: JSON syntax, Schema, Renderer.
import type { ReactNode } from "react";
import type { LocatedDiagnostic, ParseIssue } from "./analyze.ts";
import type { RendererEntry } from "./renderer-events.ts";
import type { Range } from "./position.ts";

/** Selects `range` in the editor, if the editor still holds the text the range was computed from. */
export type Jump = (range: Range) => void;

function Group({
  id,
  title,
  count,
  children,
}: {
  id: string;
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="pg-group">
      <h2 id={id}>
        {title} <span className="pg-count">{count}</span>
      </h2>
      {children}
    </section>
  );
}

export function ParseErrors({ errors, onJump }: { errors: readonly ParseIssue[]; onJump: Jump }) {
  return (
    <Group id="pg-parse-title" title="JSON syntax" count={errors.length}>
      <div data-testid="parse-errors">
        {errors.length === 0 ? (
          <p className="pg-empty">Valid JSON.</p>
        ) : (
          <ul>
            {errors.map((e, i) => (
              <li key={`${e.offset}-${e.reason}-${i}`}>
                <button
                  type="button"
                  data-testid="parse-error"
                  className="pg-item"
                  data-severity="error"
                  onClick={() => onJump({ offset: e.offset, length: e.length })}
                >
                  <span className="pg-badge pg-error">error</span>
                  <span className="pg-pos">{`line ${e.line}, column ${e.column}`}</span>
                  <span className="pg-msg">{e.reason}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Group>
  );
}

export function SchemaDiagnostics({
  items,
  skipped,
  onJump,
}: {
  items: readonly LocatedDiagnostic[];
  skipped: boolean;
  onJump: Jump;
}) {
  return (
    <Group id="pg-schema-title" title="Schema" count={items.length}>
      <div data-testid="schema-diagnostics">
        {items.length === 0 ? (
          <p className="pg-empty">
            {skipped ? "Skipped while the JSON is malformed." : "No diagnostics."}
          </p>
        ) : (
          <ul>
            {items.map((d, i) => (
              <li key={`${d.diagnostic.code}-${d.pathText}-${i}`}>
                <button
                  type="button"
                  data-testid="schema-diagnostic"
                  className="pg-item"
                  data-code={d.diagnostic.code}
                  data-severity={d.diagnostic.severity}
                  data-path={d.pathText}
                  onClick={() => onJump({ offset: d.offset, length: d.length })}
                >
                  <span className={`pg-badge pg-${d.diagnostic.severity}`}>
                    {d.diagnostic.severity}
                  </span>
                  <span className="pg-code">{d.diagnostic.code}</span>
                  <span className="pg-path">{d.pathText === "" ? "(document)" : d.pathText}</span>
                  <span className="pg-pos">{`${d.line}:${d.column}`}</span>
                  <span className="pg-msg">{d.diagnostic.message}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Group>
  );
}

export function RendererDiagnostics({ entries }: { entries: readonly RendererEntry[] }) {
  return (
    <Group id="pg-renderer-title" title="Renderer" count={entries.length}>
      <div data-testid="renderer-diagnostics">
        {entries.length === 0 ? (
          <p className="pg-empty">Nothing reported by the renderer.</p>
        ) : (
          <ul>
            {entries.map((e) => (
              <li
                key={e.id}
                data-testid="renderer-diagnostic"
                data-kind={e.kind}
                data-code={e.label}
                data-severity={e.severity}
                className="pg-item pg-static"
              >
                <span className={`pg-badge pg-${e.severity}`}>{e.severity}</span>
                <span className="pg-code">{e.label}</span>
                {e.where !== "" && <span className="pg-path">{e.where}</span>}
                <span className="pg-msg">{e.message}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Group>
  );
}
