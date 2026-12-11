// `?page=registry`: a document that uses the registry items, copied into ./registry as a user would
// copy them (registry/test keeps the copies equal to the source). One more custom name is left
// unregistered on purpose. Checked by e2e/tests/registry.spec.ts.
import { DistillRenderer } from "@8sk-tty/distill";
import { insightCard } from "./registry/insight-card.tsx";
import { kpiCard } from "./registry/kpi-card.tsx";

const doc = {
  version: "1",
  meta: { title: "レジストリの部品", locale: "ja-JP" },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "orders",
        type: "custom",
        name: "kpi-card",
        title: "受注件数",
        props: { value: 1240, unit: "件", change: 0.12, note: "前月比" },
      },
      {
        id: "churn",
        type: "custom",
        name: "kpi-card",
        title: "継続件数",
        props: { value: 982, unit: "件", change: -0.034 },
      },
      {
        id: "flat",
        type: "custom",
        name: "kpi-card",
        title: "解約件数",
        // A fall too small to show: it is displayed as 0%.
        props: { value: 31, unit: "件", change: -0.0003 },
      },
      {
        id: "review",
        type: "custom",
        name: "insight-card",
        title: "今月の考察",
        props: {
          // The tag must show up as text.
          summary: '受注は伸びた一方で、解約の内訳に偏りがある。<img src="x" alt="injected">',
          highlights: [{ text: "新規の受注が増えた" }],
          concerns: [{ text: "小口の解約が続いている" }],
        },
      },
      { id: "funnel", type: "custom", name: "funnel", title: "登録していないブロック", props: {} },
    ],
  },
};

const blocks = [kpiCard, insightCard];

/** What `onError` reported, for the spec. */
const diagnostics: unknown[] = [];
Object.assign(window, { __registryDiagnostics: diagnostics });

export function RegistryPage() {
  return (
    <div data-host="registry" className="p-4" style={{ width: 960 }}>
      <DistillRenderer
        document={doc}
        blocks={blocks}
        onError={(event) => {
          if (event.kind === "diagnostics") diagnostics.push(...event.diagnostics);
        }}
      />
    </div>
  );
}
