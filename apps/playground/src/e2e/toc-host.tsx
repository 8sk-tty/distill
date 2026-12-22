// Hosts a table of contents jump has to cope with (e2e/tests/toc.spec.ts). URL: /toc-host.html?host=...
//   late    controlled state, applied 150ms after each change
//   slow    controlled state, applied 1500ms after each change (longer than 30 frames)
//   veto    controlled state, changes ignored until `window.tocHost.allow()`; it still re-renders
//   shadow  uncontrolled, the renderer inside a shadow root
//   rebuild controlled state applied at once, a new document object (same content) on every render
//   stamp   like rebuild, with a new `meta.generatedAt` on every render
//   bigint  like rebuild, with a custom block whose props hold a BigInt
// `window.tocHost.replaceDocument()` passes the renderer a document in which another section, drawn
// open, takes the place of "Last". `window.tocHost.onCommit` runs after each commit of the host's own
// updates, before passive effects.
import { DistillRenderer, defineBlock, type DistillState } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { StrictMode, useEffect, useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { z } from "zod";

declare global {
  interface Window {
    tocHost: { allow(): void; replaceDocument(): void; onCommit?: () => void };
  }
}

const host = new URLSearchParams(location.search).get("host");

/** A prop only a JavaScript host can pass: `JSON.stringify` throws on it. */
const blocks = [
  defineBlock({
    name: "e2e-total",
    props: z.object({ total: z.bigint() }),
    component: ({ props }) => <p>Total {String(props.total)}</p>,
  }),
];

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
second.root.children.splice(3, 0, {
  id: "other",
  type: "section",
  title: "Other",
  children: [filler("in-other")],
});
let allowed = false;
let stamp = 0;

/** The document of this render, for the hosts that build a new one each time. */
function rebuilt(): unknown {
  const next = makeDocument("Hosts");
  if (host === "stamp")
    next.meta.generatedAt = new Date(Date.UTC(2026, 11, 1, 0, 0, ++stamp)).toISOString();
  if (host === "bigint")
    next.root.children.push({
      id: "custom",
      type: "custom",
      name: "e2e-total",
      props: { total: 1n },
    } as never);
  return next;
}

const rebuilds = host === "rebuild" || host === "stamp" || host === "bigint";

function App() {
  const [document, setDocument] = useState(first);
  const [state, setState] = useState<DistillState>({ switch: {}, sort: {} });
  const [, setRefused] = useState(0);
  useEffect(() => {
    window.tocHost = {
      ...window.tocHost,
      allow: () => {
        allowed = true;
      },
      replaceDocument: () => setDocument(second),
    };
  }, []);
  // A parent's layout effect: after the renderer's own, before any passive effect.
  useLayoutEffect(() => window.tocHost?.onCommit?.());
  if (host === "shadow") return <DistillRenderer document={document} mode="report" />;
  return (
    <DistillRenderer
      document={rebuilds ? rebuilt() : document}
      blocks={blocks}
      mode="report"
      state={state}
      onStateChange={(next) => {
        if (rebuilds) setState(next);
        else if (host === "late") setTimeout(() => setState(next), 150);
        else if (host === "slow") setTimeout(() => setState(next), 1500);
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
