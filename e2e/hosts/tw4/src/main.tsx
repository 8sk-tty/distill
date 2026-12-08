// Stage 0 scaffold. T2.7 adds the CSS import order switch (?order=before|after) and host chrome.
import { DistillRenderer } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { createRoot } from "react-dom/client";
import doc from "../../../../samples/clean/kpi-dashboard.json";

createRoot(document.getElementById("root") as HTMLElement).render(<DistillRenderer document={doc} />);
