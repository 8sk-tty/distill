// Two renderers of one document on one page (e2e/tests/toc.spec.ts): their DOM ids must differ and each
// table of contents must jump inside its own renderer. URL: /toc-two.html
// With ?mode=slides it is two decks, for the keyboard (e2e/tests/m8-finish.spec.ts).
import { DistillRenderer } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { allSamples } from "../samples.ts";

const doc = allSamples["clean/m4-toc"];

const mode = new URLSearchParams(location.search).get("mode") === "slides" ? "slides" : "report";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <DistillRenderer document={doc} mode={mode} />
    <DistillRenderer document={doc} mode={mode} />
  </StrictMode>,
);
