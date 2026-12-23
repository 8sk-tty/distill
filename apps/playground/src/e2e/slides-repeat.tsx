// A `repeat` on slides with a `blockHeader` slot whose height differs by title. Spec:
// e2e/tests/slides-repeat.spec.ts.
// URL: /slides-repeat.html?doc=<path> (a dev-server page like slides-gaps.html; not in the build's inputs).
// The document is served by the spec with page.route. "Osaka" has 100 px below the default header, and
// "Tokyo" a 4 px header in its place.
import { type BlockHeaderSlotProps, DistillRenderer } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { createRoot } from "react-dom/client";

function Header({ title, children }: BlockHeaderSlotProps) {
  if (title === "Tokyo") return <div style={{ height: 4 }} />;
  return (
    <div>
      {children}
      {title === "Osaka" && <div style={{ height: 100 }} />}
    </div>
  );
}

const SLOTS = { blockHeader: Header };

const response = await fetch(new URLSearchParams(location.search).get("doc") ?? "");
createRoot(document.getElementById("root")!).render(
  <DistillRenderer document={await response.json()} mode="slides" slots={SLOTS} />,
);
