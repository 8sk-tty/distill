// Print CSS fixtures (T2.2): the multi-page report mounted as a print tree, on its own and inside host layout wrappers.
import { DistillRenderer } from "@8sk-tty/distill";
import type { ReactElement } from "react";
import { createPortal } from "react-dom";
import { hostTheme, probe, reportDocument } from "./doc.ts";

function Report({ target }: { target: "screen" | "print" }): ReactElement {
  const theme = hostTheme();
  const { onReady } = probe();
  return (
    <DistillRenderer
      document={reportDocument}
      mode="report"
      target={target}
      theme={theme}
      onReady={onReady}
    />
  );
}

/** A host shell the print CSS has to see through: padding, a fixed-height scroll area, a flex row with a sidebar, host-only UI. */
function HostShell({ children }: { children: ReactElement }): ReactElement {
  return (
    <div
      data-host="shell"
      style={{
        display: "flex",
        height: "100vh",
        overflow: "hidden",
        background: "#222",
        padding: 24,
      }}
    >
      <aside data-host="sidebar" style={{ width: 200, background: "#444", color: "#fff" }}>
        host sidebar
      </aside>
      <main data-host="main" style={{ flex: 1, minWidth: 0, overflow: "auto", padding: 16 }}>
        <header data-host="toolbar" style={{ background: "#ccc" }}>
          host toolbar
        </header>
        <div data-host="content">{children}</div>
        <footer data-host="footer">host footer</footer>
      </main>
    </div>
  );
}

/**
 * A `target="print"` renderer in the page AND the pipeline's offscreen copy (what a button print mounts next to it).
 * The portal is hand-built to the contract (body child, inert, aria-hidden, inline offscreen style); the pipeline
 * itself lives on another branch.
 */
function PrintRootAndPortal(): ReactElement {
  const theme = hostTheme();
  const { onReady } = probe();
  return (
    <>
      <div data-host="content">
        <DistillRenderer
          document={reportDocument}
          mode="report"
          target="print"
          theme={theme}
          onReady={onReady}
        />
      </div>
      {createPortal(
        <div
          data-distill-print-portal=""
          inert
          aria-hidden="true"
          style={{
            position: "absolute",
            left: "-10000px",
            top: 0,
            width: "210mm",
            pointerEvents: "none",
          }}
        >
          <div data-distill-print-copy="" data-distill-target="print">
            <DistillRenderer document={reportDocument} mode="report" target="print" theme={theme} />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

export const fixtures: Record<string, () => ReactElement> = {
  /** A mounted `target="print"` root plus the pipeline's portal copy: print must show the report once. */
  "css-report-print-and-portal": () => <PrintRootAndPortal />,
  /** `target="print"` directly in the body: the print tree itself, no host. */
  "css-report-print": () => <Report target="print" />,
  /** `target="print"` nested inside host layout wrappers (flex, fixed height, scroll, padding) next to host-only UI. */
  "css-report-print-in-host": () => (
    <HostShell>
      <Report target="print" />
    </HostShell>
  ),
  /** The same report on screen (mode report), for the Ctrl+P-free baseline. */
  "css-report-screen": () => <Report target="screen" />,
};
