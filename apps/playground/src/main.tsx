// Playground: edit a Distill JSON, see validation results next to the preview.
// URL parameters: sample=clean/monthly-report  mode=dashboard|report|slides  width=390|768|1280  strict=1
import "@8sk-tty/distill/styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./playground.css";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
