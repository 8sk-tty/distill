// Insight claims (design v1/m6.md 3.3) in a browser. Spec: e2e/tests/claims.spec.ts.
// URL: /claims.html (a dev-server page like cross-filter.html; it is not in the build's inputs).
// Default: dashboard, `showClaimWarnings`, one insight whose claims differ from inline rows, one whose claims match,
// and one that reads a `url` dataset a table fetches.
// `?warnings=off`: without `showClaimWarnings`. `?mode=report|slides`. `?target=print`: the print tree.
// `?editable=1`: an `onBlockEdit` host that applies the edit, with the review badge.
// `?case=many`: an insight with 20 mismatches under a chart. `?case=notitle|long`: one mismatching insight without a
// title, or with a long one. `?case=fit&n=N`: an insight whose title is N characters, over a second insight.
// `?case=kept&n=N`: the insight of `fit` beside a custom block in a row, over a second insight.
// `?case=covered|sticky`: an insight with 20 mismatches over a second mismatching insight, or over a long table.
// `?case=cut`: a table with a text cut with "…" over a mismatching insight.
// `?case=when`: a block `when` hides until the "show" button, then two `url` claims and an inline one.
// `?toggle=1`: `showClaimWarnings` starts off and the "warnings" button turns it on.
// `?header=pass|row`: a `blockHeader` slot, `children` as they are or in a flex row beside a button.
// `?shadow=1`: the page is in an open shadow root.
// `?edit=Bearbeiten`: the label of the edit button (e2e/tests/m8-finish.spec.ts).
// `?case=correct`: two insights with a long title, one whose claims all match and one without claims.
// `?hold=1`: the `url` rows are withheld until `window.__claims.release()`.
// The "print" button calls `handle.print()`. `window.__claims` records the diagnostics and the fetches.
import {
  DistillRenderer,
  type DistillHandle,
  type DistillState,
  type Mode,
} from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import styles from "@8sk-tty/distill/styles.css?inline";
import { type ReactNode, StrictMode, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { e2eBlocks } from "./blocks.tsx";
import { makeEditHost } from "./edit-host.ts";

declare global {
  interface Window {
    __claims: {
      diagnostics: { code: string; blockId?: string; path?: (string | number)[] }[];
      fetches: number;
      release(): void;
    };
  }
}
let release = () => {};
const released = new Promise<void>((resolve) => (release = resolve));
window.__claims = { diagnostics: [], fetches: 0, release };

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
  correct: [
    {
      ...insight("right", [claim("sales", "North", 0.091)]),
      title: "北部と南部の解約率についての考察".repeat(5),
    },
    { ...insight("none", []), title: "北部と南部の解約率についての考察".repeat(5) },
  ],
};
const table = { id: "long-table", type: "table", title: "long", dataset: "long" };
const n = Number(params.get("n") ?? 10);
Object.assign(cases, {
  fit: [
    { ...insight("wrong", [claim("sales", "North", 0.124)]), title: "あ".repeat(n) },
    insight("right", [claim("sales", "North", 0.091)]),
  ],
  kept: [
    {
      id: "row",
      type: "stack",
      props: { direction: "horizontal" },
      children: [
        { id: "custom", type: "custom", name: "e2e-sort-grows", props: {} },
        { ...insight("wrong", [claim("sales", "North", 0.124)]), title: "あ".repeat(n) },
      ],
    },
    insight("right", [claim("sales", "North", 0.091)]),
  ],
  covered: [insight("wrong", twenty), insight("below", twenty)],
  cut: [
    { id: "cut-table", type: "table", title: "cut", dataset: "cut" },
    insight("wrong", [claim("sales", "North", 0.124)]),
  ],
  sticky: [insight("wrong", twenty), table],
  when: [
    { ...insight("hidden", []), when: [{ filter: "f", op: "set" }] },
    insight("a", [claim("remote", "North", 0.124)]),
    insight("b", [claim("remote", "South", 0.3)]),
    insight("inline", [claim("sales", "North", 0.124)]),
    { id: "remote-table", type: "table", title: "remote", dataset: "remote" },
  ],
});
const long = {
  type: "inline",
  columns,
  rows: Array.from({ length: 60 }, (_, i) => ({ region: `R${i}`, churn: 0.1 })),
};
const cut = {
  type: "inline",
  columns: [{ key: "note", label: "備考", type: "string" }],
  rows: [{ note: "北部の拠点の担当者による改善提案のまとめ。".repeat(8) }],
};
const extra: Record<string, object> = {
  cut: { datasets: { ...sample.datasets, cut } },
  sticky: { datasets: { ...sample.datasets, long } },
  when: { filters: [{ id: "f", type: "search", bindings: [] }] },
};
const name = params.get("case") ?? "";
const children = cases[name];
const initial = children
  ? { ...sample, ...extra[name], root: { ...sample.root, children } }
  : sample;

const HEADERS = {
  pass: ({ children }: { children: ReactNode }) => children,
  row: ({ children }: { children: ReactNode }) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, width: "100%" }}>
      {children}
      <button type="button">host</button>
    </div>
  ),
};
const header = HEADERS[params.get("header") as keyof typeof HEADERS];

function App() {
  const [doc, setDoc] = useState<unknown>(initial);
  const docRef = useRef(doc);
  docRef.current = doc;
  const onBlockEdit = useMemo(
    () => makeEditHost({ shown: docRef, onApplied: setDoc, delayMs: 0, fail: false, log: [] }),
    [],
  );
  const handle = useRef<DistillHandle>(null);
  const toggles = params.get("toggle") === "1";
  const [warnings, setWarnings] = useState(params.get("warnings") !== "off" && !toggles);
  const [state, setState] = useState<DistillState>({ switch: {}, sort: {}, filters: {} });
  return (
    <div style={{ padding: 16 }}>
      <button type="button" id="print-button" onClick={() => void handle.current?.print()}>
        print
      </button>
      {toggles && (
        <button type="button" id="warnings-button" onClick={() => setWarnings(true)}>
          warnings
        </button>
      )}
      {name === "when" && (
        <button
          type="button"
          id="show-button"
          onClick={() => setState((s) => ({ ...s, filters: { f: "x" } }))}
        >
          show
        </button>
      )}
      <div style={{ marginTop: 24 }}>
        <DistillRenderer
          ref={handle}
          document={doc}
          blocks={e2eBlocks}
          mode={(params.get("mode") ?? "dashboard") as Mode}
          target={params.get("target") === "print" ? "print" : "screen"}
          {...(warnings ? { showClaimWarnings: true } : {})}
          {...(name === "when" ? { state, onStateChange: setState } : {})}
          {...(header ? { slots: { blockHeader: header } } : {})}
          {...(params.get("editable") === "1"
            ? { editable: true, reviewBadge: true, onBlockEdit }
            : {})}
          {...(params.get("edit") ? { messages: { edit: params.get("edit")! } } : {})}
          allowedUrls={["https://example.com/"]}
          urlHandler={async () => {
            window.__claims.fetches += 1;
            if (params.get("hold") === "1") await released;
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

let container = document.getElementById("root") as HTMLElement;
if (params.get("shadow") === "1") {
  const inner = document.createElement("div");
  const style = document.createElement("style");
  style.textContent = styles;
  container.attachShadow({ mode: "open" }).append(style, inner);
  container = inner;
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
