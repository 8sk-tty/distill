// Print CSS fixtures (T2.2): the multi-page report mounted as a print tree, on its own and inside host layout wrappers.
import { DistillRenderer } from "@8sk-tty/distill";
import type { ReactElement } from "react";
import { hostTheme, probe, reportDocument } from "./doc.ts";

function Report({ target }: { target: "screen" | "print" }): ReactElement {
  const theme = hostTheme();
  const { onReady } = probe();
  return <DistillRenderer document={reportDocument} mode="report" target={target} theme={theme} onReady={onReady} />;
}

/** A host shell the print CSS has to see through: padding, a fixed-height scroll area, a flex row with a sidebar, host-only UI. */
function HostShell({ children }: { children: ReactElement }): ReactElement {
  return (
    <div data-host="shell" style={{ display: "flex", height: "100vh", overflow: "hidden", background: "#222", padding: 24 }}>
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

export const fixtures: Record<string, () => ReactElement> = {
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
