// The renderer with the `limits` of the URL, which the other pages do not take.
// Specs: e2e/tests/m9-limits.spec.ts, m10-max-slides.spec.ts. URL: /limits.html
// `?doc=<path>` the document (served by the spec with page.route), `?limits=<json>`, `?mode=`, `?target=`.
// `#print-button` calls the handle's print(). `window.__limits.codes` holds the code of every reported diagnostic.
import {
  DistillRenderer,
  type DistillHandle,
  type DistillRendererProps,
  type Mode,
  type Target,
} from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { createRef } from "react";
import { createRoot } from "react-dom/client";

declare global {
  interface Window {
    __limits: { codes: string[] };
  }
}

const params = new URLSearchParams(location.search);
window.__limits = { codes: [] };
const urlHandler: DistillRendererProps["urlHandler"] = async ({ url }) => (await fetch(url)).json();
const handle = createRef<DistillHandle>();
const doc: unknown = await (await fetch(params.get("doc") ?? "")).json();

createRoot(document.getElementById("root") as HTMLElement).render(
  <>
    <button id="print-button" type="button" onClick={() => void handle.current?.print()}>
      Print
    </button>
    <DistillRenderer
      ref={handle}
      document={doc}
      mode={(params.get("mode") ?? "dashboard") as Mode}
      target={(params.get("target") ?? "screen") as Target}
      limits={JSON.parse(params.get("limits") ?? "{}") as DistillRendererProps["limits"]}
      urlHandler={urlHandler}
      allowedUrls={["https://data.example.test/"]}
      csvExport
      readyTimeout={60_000}
      onError={(event) => {
        if (!("diagnostics" in event)) return;
        for (const d of event.diagnostics) window.__limits.codes.push(d.code);
      }}
    />
  </>,
);
