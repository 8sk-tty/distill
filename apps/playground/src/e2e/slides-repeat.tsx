// A `repeat` on slides with `blockHeader` and `blockEmpty` slots whose heights differ by title. Spec:
// e2e/tests/slides-repeat.spec.ts.
// URL: /slides-repeat.html?doc=<path> (a dev-server page like slides-gaps.html; not in the build's inputs).
// The document is served by the spec with page.route. "Osaka" has 100 px below the default header, and
// "Tokyo" a 4 px header in its place. A `url` dataset has no rows.
import {
  type BlockHeaderSlotProps,
  type BlockStateSlotProps,
  DistillRenderer,
} from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { createRoot } from "react-dom/client";

/** Every block id the header slot was told, for the spec. */
const told = ((window as { __headerIds?: Set<string> }).__headerIds = new Set<string>());

function Header({ id, title, children }: BlockHeaderSlotProps) {
  told.add(id);
  if (title === "Tokyo") return <div style={{ height: 4 }} />;
  return (
    <div>
      {children}
      {title === "Osaka" && <div style={{ height: 100 }} />}
    </div>
  );
}

/** A display for no data that is taller than the default one, for a repeat titled "Tall empty". */
function Empty({ title, children }: BlockStateSlotProps) {
  return title === "Tall empty" ? <div style={{ height: 300 }}>{children}</div> : children;
}

const SLOTS = { blockHeader: Header, blockEmpty: Empty };

const ALLOWED = ["https://example.com/"];
const noRows = async () => ({ rows: [] });

const response = await fetch(new URLSearchParams(location.search).get("doc") ?? "");
createRoot(document.getElementById("root")!).render(
  <DistillRenderer
    document={await response.json()}
    mode="slides"
    slots={SLOTS}
    allowedUrls={ALLOWED}
    urlHandler={noRows}
  />,
);
