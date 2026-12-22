// Two renderers of one document on one page (e2e/tests/toc.spec.ts): their DOM ids must differ and each
// table of contents must jump inside its own renderer. URL: /toc-two.html
import { DistillRenderer } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { allSamples } from "../samples.ts";

const doc = allSamples["clean/m4-toc"];

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <DistillRenderer document={doc} mode="report" />
    <DistillRenderer document={doc} mode="report" />
  </StrictMode>,
);
