// A host whose `onBlockEdit` resolves WITHOUT handing a new document back at once (it saves to a server and the page
// re-fetches later). The renderer then shows the saved text provisionally until `document` changes. The main e2e page
// (main.tsx, editable=1) replaces the document inside the handler, so it never exercises that path.
// URL: /edit-provisional.html?mode=<handler mode>
//   mode=later   (default) the handler resolves, the document stays; buttons "Deliver document" / "Deliver unrelated
//                document" give the page a new document afterwards (with the edit applied / without it).
//   mode=during  a new document that does NOT contain the edit (an older fetch landing) reaches the page while the
//                handler is still working, and then it resolves: the provisional text must not be set, so the block
//                shows what that document says and not a stale stand-in that nothing would clear.
// `window.__provisional.calls` logs every edit the handler received.
import { type BlockEdit, DistillRenderer } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { applyBlockEdit } from "@8sk-tty/distill-schema";
import { StrictMode, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { allSamples } from "../samples.ts";

declare global {
  interface Window {
    __provisional: { calls: BlockEdit[] };
  }
}
window.__provisional = { calls: [] };

const mode = new URLSearchParams(location.search).get("mode") ?? "later";
const BASE = allSamples["clean/m3-parts"];

function App() {
  const [doc, setDoc] = useState<unknown>(BASE);
  const stored = useRef<unknown>(BASE);
  // The document the host's store holds: edits land here even when the page has not been given it yet.
  const onBlockEdit = useMemo(
    () => async (edit: BlockEdit) => {
      window.__provisional.calls.push(edit);
      const result = applyBlockEdit(stored.current, edit);
      if (!result.ok) throw new Error(result.reason);
      stored.current = result.document;
      if (mode === "during") setDoc(structuredClone(BASE));
      await new Promise((r) => setTimeout(r, mode === "during" ? 50 : 10));
    },
    [],
  );
  return (
    <>
      <p>
        <button type="button" onClick={() => setDoc(stored.current)}>
          Deliver document
        </button>
        <button type="button" onClick={() => setDoc(structuredClone(BASE))}>
          Deliver unrelated document
        </button>
      </p>
      <DistillRenderer
        document={doc}
        mode="report"
        editable
        reviewBadge
        onBlockEdit={onBlockEdit}
      />
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
