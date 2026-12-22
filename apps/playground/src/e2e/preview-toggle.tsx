// Turns `pagePreview` on and off after the report is ready (e2e/tests/page-preview-toggle.spec.ts).
// The resolver serves page 0 only, so the error of the next page is met by the preview's copy, which reads every
// row up to print.maxRows (above the 500 rows of one request), and not by the screen table. `window.previewToggle` switches the prop and logs each onReady.
import { DistillRenderer, type Resolver } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

declare global {
  interface Window {
    previewToggle: { set(on: boolean): void; ready: { errors: number }[] };
  }
}

const document_ = {
  version: "1",
  meta: { title: "Preview toggle", locale: "en-US", timezone: "UTC" },
  datasets: {
    orders: {
      type: "ref",
      sourceKey: "orders",
      columns: [{ key: "name", type: "string", label: "Name" }],
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [{ id: "orders", type: "table", dataset: "orders", print: { maxRows: 1200 } }],
  },
};

const resolvers: Record<string, Resolver> = {
  orders: async ({ page, pageSize }) => {
    if (page > 0) throw new Error("only the first page can be read");
    return {
      rows: Array.from({ length: pageSize }, (_, i) => ({ name: `Row ${i + 1}` })),
      total: pageSize * 3,
    };
  },
};

window.previewToggle = { set: () => {}, ready: [] };

function App() {
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    window.previewToggle.set = setPreview;
  }, []);
  return (
    <DistillRenderer
      document={document_}
      mode="report"
      resolvers={resolvers}
      pagePreview={preview}
      onReady={(info) => window.previewToggle.ready.push(info)}
    />
  );
}

createRoot(window.document.getElementById("root")!).render(<App />);
