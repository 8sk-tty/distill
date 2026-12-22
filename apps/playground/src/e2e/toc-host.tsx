// Hosts a table of contents jump has to cope with (e2e/tests/toc.spec.ts). URL: /toc-host.html?host=...
//   late    controlled state, applied 150ms after each change
//   veto    controlled state, changes ignored until `window.tocHost.allow()`; it still re-renders
//   shadow  uncontrolled, the renderer inside a shadow root
//   rebuild controlled state applied at once, a new document object (same content) on every render
// `window.tocHost.replaceDocument()` passes the renderer a new document.
import { DistillRenderer, type DistillState } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

declare global {
  interface Window {
    tocHost: { allow(): void; replaceDocument(): void };
  }
}

const host = new URLSearchParams(location.search).get("host");

const filler = (id: string) => ({
  id,
  type: "markdown",
  props: { content: Array.from({ length: 30 }, (_, i) => `Line ${i + 1}.`).join("\n\n") },
});

const closed = (id: string, title: string, children: unknown[]) => ({
  id,
  type: "section",
  title,
  props: { collapsible: true, defaultOpen: false },
  children,
});

const makeDocument = (title: string) => ({
  version: "1",
  meta: { title, locale: "en-US", timezone: "UTC", generatedAt: "2026-12-01T00:00:00Z" },
  report: { toc: true },
  root: {
    id: "root",
    type: "grid",
    children: [
      filler("before"),
      closed("parent", "Parent", [
        { id: "child", type: "section", title: "Plain child", children: [filler("in-child")] },
      ]),
      filler("between"),
      // Last on the page: while it is closed there is nothing below it to scroll into.
      closed("last", "Last", [filler("in-last")]),
    ],
  },
});

const first = makeDocument("Hosts");
const second = makeDocument("Hosts, replaced");
let allowed = false;

function App() {
  const [document, setDocument] = useState(first);
  const [state, setState] = useState<DistillState>({ switch: {}, sort: {} });
  const [, setRefused] = useState(0);
  useEffect(() => {
    window.tocHost = {
      allow: () => {
        allowed = true;
      },
      replaceDocument: () => setDocument(second),
    };
  }, []);
  if (host === "shadow") return <DistillRenderer document={document} mode="report" />;
  return (
    <DistillRenderer
      document={host === "rebuild" ? makeDocument("Hosts") : document}
      mode="report"
      state={state}
      onStateChange={(next) => {
        if (host === "rebuild") setState(next);
        else if (host === "late") setTimeout(() => setState(next), 150);
        else if (allowed) setState(next);
        // The renderer takes the parent's state again on the next render.
        else setRefused((n) => n + 1);
      }}
    />
  );
}

let container = window.document.getElementById("root") as HTMLElement;
if (host === "shadow") {
  const inner = window.document.createElement("div");
  container.attachShadow({ mode: "open" }).append(inner);
  container = inner;
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
