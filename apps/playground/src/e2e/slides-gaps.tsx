// Slides mode together with filters, `when` and the slots, in a browser. Spec: e2e/tests/slides-gaps.spec.ts.
// URL: /slides-gaps.html (a dev-server page like bare-blocks.html; it is not in the build's inputs).
// `?doc=<path>`: the document, served by the spec with page.route. The mode is "slides".
// `?editable=1`: the renderer is `editable` with an `onBlockEdit` that does nothing, so blocks have their edit forms.
// `?header=short|tall`: a `blockHeader` slot, the default header alone or with 200 px below it. The `slots`
// object is a new one on every render, of the same components.
// `?state=held`: the host holds the state, applies the changes, and takes filters from `__gaps.setFilters`.
import { DistillRenderer, type DistillState } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { type ReactNode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

declare global {
  interface Window {
    __gaps: {
      /** The filters of each state the renderer reported. */
      reported: unknown[];
      /** The rows of the chart marks `onBlockClick` heard. */
      clicks: unknown[];
      setFilters(filters: DistillState["filters"]): void;
      setHeader(header: "short" | "tall"): void;
      rerender(): void;
    };
  }
}

const params = new URLSearchParams(location.search);

const HEADERS = {
  short: ({ children }: { children: ReactNode }) => <div data-testid="slot-short">{children}</div>,
  tall: ({ children }: { children: ReactNode }) => (
    <div data-testid="slot-tall">
      {children}
      <div style={{ height: 200 }} />
    </div>
  ),
};

function Page({ doc }: { doc: unknown }) {
  const [header, setHeader] = useState(params.get("header") as keyof typeof HEADERS | null);
  const [state, setState] = useState<DistillState>({ switch: {}, sort: {}, filters: {} });
  const [, setRenders] = useState(0);
  useEffect(() => {
    Object.assign(window.__gaps, {
      setFilters: (filters: DistillState["filters"]) => setState((s) => ({ ...s, filters })),
      setHeader,
      rerender: () => setRenders((n) => n + 1),
    });
  }, []);
  const held = params.get("state") === "held";
  return (
    <DistillRenderer
      document={doc}
      mode="slides"
      locale="ja-JP"
      {...(held ? { state } : {})}
      onStateChange={(next) => {
        window.__gaps.reported.push(next.filters ?? {});
        if (held) setState(next);
      }}
      {...(params.get("editable") === "1" ? { editable: true, onBlockEdit: async () => {} } : {})}
      {...(header ? { slots: { blockHeader: HEADERS[header] } } : {})}
      onBlockClick={(event) => {
        if (event.kind === "chart_mark") window.__gaps.clicks.push(event.row);
      }}
    />
  );
}

const noop = () => {};
window.__gaps = { reported: [], clicks: [], setFilters: noop, setHeader: noop, rerender: noop };
const response = await fetch(params.get("doc") ?? "");
createRoot(document.getElementById("root")!).render(<Page doc={await response.json()} />);
