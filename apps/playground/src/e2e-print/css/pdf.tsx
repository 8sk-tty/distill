// Fixtures of the T2.6 print e2e (e2e/tests/print.spec.ts): a multi-page report with host chrome and a 2 s resolver.
import {
  DistillRenderer,
  useDistillPrint,
  type DistillHandle,
  type Resolver,
  type Row,
  type Theme,
} from "@8sk-tty/distill";
import { useMemo, useRef, type ReactElement } from "react";
import { pdfDocument, REMOTE_ROWS, RESOLVER_DELAY_MS } from "./pdf-doc.ts";

declare global {
  interface Window {
    /** Timeline of the slow resolver and of readiness (performance.now() ms), read by the spec. */
    __pdfFixture?: {
      resolverStart?: number;
      resolverDone?: number;
      readyAt?: number;
      errors?: number;
    };
  }
}

/** Answers after RESOLVER_DELAY_MS; the first call and the latest answer are timestamped on window.__pdfFixture. */
function slowResolver(): Resolver {
  return async ({ page, pageSize }) => {
    const probe = (window.__pdfFixture ??= {});
    probe.resolverStart ??= performance.now();
    await new Promise((resolve) => setTimeout(resolve, RESOLVER_DELAY_MS));
    const rows: Row[] = [];
    for (let i = page * pageSize; i < Math.min((page + 1) * pageSize, REMOTE_ROWS); i++)
      rows.push({ id: `REMOTE-${i + 1}`, value: (i + 1) * 10 });
    probe.resolverDone = performance.now();
    return { rows, total: REMOTE_ROWS };
  };
}

/** Host variables of a shadcn app (dark here) that `?theme=shadcn` puts on <html>: on screen the shadcn chain of the
 *  renderer picks them up; under print they must be ignored (the report prints in the light default palette). */
const SHADCN_HOST_VARS: Record<string, string> = {
  "--background": "oklch(0.2 0.05 280)",
  "--foreground": "oklch(0.95 0.02 90)",
  "--card": "oklch(0.3 0.08 280)",
  "--card-foreground": "oklch(0.95 0.02 90)",
  "--muted": "oklch(0.35 0.06 280)",
  "--border": "oklch(0.5 0.1 280)",
  "--primary": "oklch(0.7 0.2 20)",
  "--chart-1": "oklch(0.7 0.25 20)",
};

/** `?theme=shadcn`: the shadcn theme chain with the host variables above. Otherwise the default theme. */
function pdfTheme(): Theme {
  if (new URLSearchParams(location.search).get("theme") !== "shadcn") return "default";
  for (const [name, value] of Object.entries(SHADCN_HOST_VARS))
    document.documentElement.style.setProperty(name, value);
  return "shadcn";
}

const onReady = ({ errors }: { errors: number }) =>
  Object.assign((window.__pdfFixture ??= {}), { readyAt: performance.now(), errors });

/** The report as a `target="print"` mount (automated PDF), inside host chrome that must not reach the print. */
function PdfDirect(): ReactElement {
  const resolvers = useMemo(() => ({ slow: slowResolver() }), []);
  const theme = pdfTheme();
  return (
    <div style={{ padding: 24 }}>
      <header data-host-ui style={{ background: "#ccc" }}>
        HOST-CHROME-HEADER
      </header>
      <aside data-host-ui>HOST-CHROME-SIDEBAR</aside>
      <DistillRenderer
        document={pdfDocument}
        mode="report"
        target="print"
        theme={theme}
        resolvers={resolvers}
        onReady={onReady}
      />
      <footer data-host-ui>HOST-CHROME-FOOTER</footer>
    </div>
  );
}

/** The same report on screen with a host print button (`useDistillPrint`): the print runs on the pipeline's offscreen copy. */
function PdfButton(): ReactElement {
  const ref = useRef<DistillHandle>(null);
  const { print, status } = useDistillPrint(ref);
  const resolvers = useMemo(() => ({ slow: slowResolver() }), []);
  const theme = pdfTheme();
  return (
    <div style={{ padding: 24 }}>
      <header data-host-ui style={{ background: "#ccc" }}>
        HOST-CHROME-HEADER
        <button id="print-button" type="button" onClick={() => void print()}>
          Print
        </button>
        <span data-testid="print-status">{status}</span>
      </header>
      <aside data-host-ui>HOST-CHROME-SIDEBAR</aside>
      <DistillRenderer
        ref={ref}
        document={pdfDocument}
        theme={theme}
        resolvers={resolvers}
        onReady={onReady}
      />
      <footer data-host-ui>HOST-CHROME-FOOTER</footer>
    </div>
  );
}

export const fixtures: Record<string, () => ReactElement> = {
  "pdf-direct": () => <PdfDirect />,
  "pdf-button": () => <PdfButton />,
};
