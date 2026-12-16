// A host whose `onBlockEdit` resolves WITHOUT handing a new document back at once (it saves to a server and the page
// re-fetches later). The renderer then shows the saved text provisionally until `document` changes. The main e2e page
// (main.tsx, editable=1) replaces the document inside the handler, so it never exercises that path.
// URL: /edit-provisional.html?mode=<handler mode>
//   mode=later   (default) the handler resolves, the document stays; buttons "Deliver document" / "Deliver unrelated
//                document" give the page a new document afterwards (with the edit applied / without it).
//               "Deliver swapped blocks" puts note-warning where note-info was (the frame at that place gets another
//               block), "Deliver rewritten document" changes note-info's own text.
//   mode=slow    like "later", but the handler takes 600 ms to answer.
//   mode=switch  like "slow", in dashboard mode with note-info and note-warning as the two tabs of a switch: only the
//                selected tab is mounted, so a click on the other tab unmounts the frame of the block being saved.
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

/** BASE with its first two callouts (note-info, note-warning) as the tabs of one switch. */
function tabbed(): unknown {
  const copy = structuredClone(BASE) as { root: { children: { children: unknown[] }[] } };
  const list = copy.root.children[0]!.children;
  const pair = list.splice(0, 2);
  list.unshift({ id: "scenario", type: "switch", props: { control: "tabs" }, children: pair });
  return copy;
}
const START = mode === "switch" ? tabbed() : BASE;

/** BASE with the first two callouts of the notes section swapped (a different block at each of the two places). */
function swapped(): unknown {
  const copy = structuredClone(BASE) as { root: { children: { children: unknown[] }[] } };
  const list = copy.root.children[0]!.children;
  [list[0], list[1]] = [list[1], list[0]];
  return copy;
}

/** BASE with note-info's text rewritten, as a host that took a change from somewhere else would deliver it. */
function rewritten(): unknown {
  const copy = structuredClone(BASE) as {
    root: { children: { children: { id: string; props: { body: string } }[] }[] };
  };
  copy.root.children[0]!.children.find((b) => b.id === "note-info")!.props.body =
    "Someone else rewrote this.";
  return copy;
}

function App() {
  const [doc, setDoc] = useState<unknown>(START);
  const stored = useRef<unknown>(START);
  // The document the host's store holds: edits land here even when the page has not been given it yet.
  const onBlockEdit = useMemo(
    () => async (edit: BlockEdit) => {
      window.__provisional.calls.push(edit);
      const result = applyBlockEdit(stored.current, edit);
      if (!result.ok) throw new Error(result.reason);
      stored.current = result.document;
      if (mode === "during") setDoc(structuredClone(BASE));
      await new Promise((r) =>
        setTimeout(r, mode === "during" ? 50 : mode === "slow" || mode === "switch" ? 600 : 10),
      );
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
        <button type="button" onClick={() => setDoc(swapped())}>
          Deliver swapped blocks
        </button>
        <button type="button" onClick={() => setDoc(rewritten())}>
          Deliver rewritten document
        </button>
      </p>
      <DistillRenderer
        document={doc}
        mode={mode === "switch" ? "dashboard" : "report"}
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
