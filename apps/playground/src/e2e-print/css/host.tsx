// Print CSS fixtures (T2.2): host pages for the Ctrl+P path (no marker) and a page without Distill.
import { DistillRenderer } from "@8sk-tty/distill";
import type { ReactElement } from "react";
import { hostTheme, probe, reportDocument } from "./doc.ts";

const filler = Array.from({ length: 40 }, (_, i) => <p key={i}>host paragraph {i + 1}</p>);

/** A host page with host-only UI around an on-screen Distill report: what Ctrl+P prints without the marker. */
function HostWithDistill(): ReactElement {
  const theme = hostTheme();
  const { onReady } = probe();
  return (
    <div data-host="page" style={{ padding: 16 }}>
      <header data-host="toolbar" style={{ background: "#ccc" }}>
        host toolbar (Ctrl+P keeps me)
      </header>
      <nav data-host="nav">host nav</nav>
      <section data-host="content">
        <DistillRenderer
          document={reportDocument}
          mode="report"
          target="screen"
          theme={theme}
          onReady={onReady}
        />
      </section>
      <footer data-host="footer">host footer (Ctrl+P keeps me)</footer>
    </div>
  );
}

/** A plain host page with no Distill at all: the print CSS must not touch it (also with the marker set by hand). */
function PlainHost(): ReactElement {
  hostTheme();
  return (
    <div data-host="page" style={{ padding: 16 }}>
      <header data-host="toolbar">plain toolbar</header>
      <main data-host="content">{filler}</main>
      <footer data-host="footer">plain footer</footer>
    </div>
  );
}

export const fixtures: Record<string, () => ReactElement> = {
  "css-host-ctrlp": () => <HostWithDistill />,
  "css-host-plain": () => <PlainHost />,
};
