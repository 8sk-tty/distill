// Insight claims (design v1/m6.md 3.3) in a browser. Spec: e2e/tests/claims.spec.ts.
// URL: /claims.html (a dev-server page like cross-filter.html; it is not in the build's inputs).
// Default: dashboard, `showClaimWarnings`, one insight whose claims differ from inline rows, one whose claims match,
// and one that reads a `url` dataset a table fetches.
// `?warnings=off`: without `showClaimWarnings`. `?mode=report|slides`. `?target=print`: the print tree.
// `?editable=1`: an `onBlockEdit` host that applies the edit, with the review badge.
// `?case=many`: an insight with 20 mismatches under a chart. `?case=notitle|long`: one mismatching insight without a
// title, or with a long one.
// The "print" button calls `handle.print()`. `window.__claims` records the diagnostics and the fetches.
import { DistillRenderer, type DistillHandle, type Mode } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { StrictMode, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { makeEditHost } from "./edit-host.ts";

declare global {
  interface Window {
    __claims: { diagnostics: { code: string; blockId?: string }[]; fetches: number };
  }
}
window.__claims = { diagnostics: [], fetches: 0 };

const params = new URLSearchParams(location.search);

const columns = [
  { key: "region", label: "地域", type: "string" },
  {
    key: "churn",
    label: "解約率",
    type: "number",
    format: { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 },
  },
];
const rows = [
  { region: "North", churn: 0.091 },
  { region: "South", churn: 0.2 },
];
const claim = (dataset: string, region: string, value: number, text?: string) => ({
  ...(text ? { text } : {}),
  dataset,
  where: { region },
  field: "churn",
  value,
});
const insight = (id: string, claims: unknown[]) => ({
  id,
  type: "insight",
  title: id,
  props: { summary: "北部の解約率は 12.4% でした。", reviewStatus: "ai", claims },
});

const chartProps = { chartType: "bar", x: "region", series: [{ field: "churn" }] };

const sample = {
  version: "1",
  meta: { title: "Insight claims", locale: "ja-JP" },
  datasets: {
    sales: { type: "inline", columns, rows },
    remote: { type: "url", url: "https://example.com/claims.json", columns },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      insight("wrong", [
        claim("sales", "North", 0.124, "北部の解約率 <b>{actual}</b>"),
        claim("sales", "South", 0.3),
      ]),
      insight("right", [claim("sales", "North", 0.091)]),
      insight("remote-wrong", [claim("remote", "North", 0.124, "北部の解約率 (url)")]),
      { id: "remote-table", type: "table", title: "remote", dataset: "remote" },
    ],
  },
};

const twenty = Array.from({ length: 20 }, (_, i) =>
  claim("sales", "North", 0.2 + i / 100, `項目 ${i + 1}`),
);
const one = (title: string | undefined) => ({
  id: "wrong",
  type: "insight",
  title,
  props: {
    summary: "北部の解約率は 12.4% でした。".repeat(8),
    claims: [claim("sales", "North", 0.124)],
  },
});
const cases: Record<string, unknown[]> = {
  many: [
    { id: "chart", type: "chart", dataset: "sales", props: chartProps },
    insight("wrong", twenty),
  ],
  notitle: [one(undefined)],
  long: [one("北部と南部の解約率についての考察".repeat(5))],
};
const children = cases[params.get("case") ?? ""];
const initial = children ? { ...sample, root: { ...sample.root, children } } : sample;

function App() {
  const [doc, setDoc] = useState<unknown>(initial);
  const docRef = useRef(doc);
  docRef.current = doc;
  const onBlockEdit = useMemo(
    () => makeEditHost({ shown: docRef, onApplied: setDoc, delayMs: 0, fail: false, log: [] }),
    [],
  );
  const handle = useRef<DistillHandle>(null);
  return (
    <div style={{ padding: 16 }}>
      <button type="button" id="print-button" onClick={() => void handle.current?.print()}>
        print
      </button>
      <div style={{ marginTop: 24 }}>
        <DistillRenderer
          ref={handle}
          document={doc}
          mode={(params.get("mode") ?? "dashboard") as Mode}
          target={params.get("target") === "print" ? "print" : "screen"}
          {...(params.get("warnings") === "off" ? {} : { showClaimWarnings: true })}
          {...(params.get("editable") === "1"
            ? { editable: true, reviewBadge: true, onBlockEdit }
            : {})}
          allowedUrls={["https://example.com/"]}
          urlHandler={async () => {
            window.__claims.fetches += 1;
            return { rows };
          }}
          onError={(event) => {
            if (event.kind === "diagnostics")
              window.__claims.diagnostics.push(...event.diagnostics);
          }}
        />
      </div>
    </div>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
