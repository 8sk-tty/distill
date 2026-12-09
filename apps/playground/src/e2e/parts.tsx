// Test harness for the UI parts (T1.11). Used by e2e/tests/stage1-styles-ui.spec.ts and the styles specs.
// URL: /parts.html?theme=default|shadcn&scheme=light|dark&width=<px>
// Renders one `.ds-root` containing every UI part in several states; each part sits in an element
// with a stable data-testid (part-card, part-badge, part-skeleton, part-fallback-<kind>,
// part-fallback-<kind>-retry, part-banner-info, part-banner-warning, part-tabs, part-select).
import "@8sk-tty/distill/styles.css";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Badge,
  Banner,
  Card,
  Fallback,
  Select,
  Skeleton,
  Tabs,
  choicePanelId,
  choiceTabId,
} from "../../../../packages/react/src/ui/index.tsx";
import type { FallbackKind } from "../../../../packages/react/src/internal/contracts.ts";

const params = new URLSearchParams(location.search);
const theme = params.get("theme") === "shadcn" ? "shadcn" : "default";
const scheme = params.get("scheme") === "dark" ? "dark" : "light";
const width = params.get("width");
document.documentElement.dataset.pageScheme = scheme;

const KINDS: FallbackKind[] = [
  "invalid",
  "unsupported",
  "missing-resolver",
  "data-error",
  "render-error",
];
const MESSAGES: Record<FallbackKind, string> = {
  invalid: "このブロックは表示できません",
  unsupported: "このブロックはこの版の Distill では表示できません",
  "missing-resolver": "データの取得方法が登録されていません",
  "data-error": "データを取得できませんでした",
  "render-error": "表示中にエラーが起きました",
};
const ITEMS = [
  { id: "overview", label: "概要" },
  { id: "monthly", label: "月別の推移" },
  { id: "region", label: "地域別" },
  { id: "product", label: "商品別" },
  { id: "channel", label: "チャネル別" },
  { id: "customer-segment", label: "顧客セグメント別の詳細" },
];
const FEW_ITEMS = ITEMS.slice(0, 3);
const FRUITS = [
  { id: "apple", label: "Apple" },
  { id: "banana", label: "Banana" },
  { id: "cherry", label: "Cherry" },
];
// `minmax(0, 1fr)`: a grid item must not grow with the tab list (min-width:auto), the list scrolls instead.
const STACK = { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 } as const;

function Tile({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <div data-testid={id}>
      <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 4 }}>{title}</div>
      {children}
    </div>
  );
}

function App() {
  const [tab, setTab] = useState("overview");
  const [tabFew, setTabFew] = useState("overview");
  const [select, setSelect] = useState("overview");
  const [fruit, setFruit] = useState("apple");
  const [retries, setRetries] = useState<Record<string, number>>({});
  const retry = (kind: string) => setRetries((r) => ({ ...r, [kind]: (r[kind] ?? 0) + 1 }));

  const root = (
    <div
      className="ds-root"
      data-ds-theme={theme}
      data-testid="ds-root"
      style={{ padding: 16, width: width ? Number(width) : undefined, boxSizing: "border-box" }}
    >
      <div id="parts-group">
        <Tile id="part-card" title="Card">
          <div className="parts-row" style={{ alignItems: "stretch" }}>
            <div style={{ flex: "1 1 260px" }}>
              <Card title="売上" description="直近 30 日" footer={<span>他 3 件</span>}>
                <div style={{ fontSize: 28, fontWeight: 600 }}>¥12,480,000</div>
              </Card>
            </div>
            <div style={{ flex: "1 1 200px" }}>
              <Card>タイトルなしのカード</Card>
            </div>
          </div>
        </Tile>

        <Tile id="part-badge" title="Badge">
          <div className="parts-row">
            <Badge tone="positive">+12.4%</Badge>
            <Badge tone="negative">−3.1%</Badge>
            <Badge tone="neutral">±0.0%</Badge>
          </div>
        </Tile>

        <Tile id="part-skeleton" title="Skeleton">
          <div className="parts-row" style={{ alignItems: "stretch" }}>
            <div style={{ flex: "1 1 200px" }} data-testid="part-skeleton-block">
              <Skeleton />
            </div>
            <div style={{ flex: "1 1 200px" }} data-testid="part-skeleton-lines">
              <Skeleton lines={4} />
            </div>
          </div>
        </Tile>

        <Tile id="part-fallbacks" title="Fallback (kind × retry)">
          <div style={STACK}>
            {KINDS.map((kind) => (
              <div key={kind} data-testid={`part-fallback-${kind}`}>
                <Fallback
                  kind={kind}
                  title="売上の推移"
                  message={MESSAGES[kind]}
                  blockId={`block-${kind}`}
                />
              </div>
            ))}
            {KINDS.map((kind) => (
              <div key={`${kind}-retry`} data-testid={`part-fallback-${kind}-retry`}>
                <Fallback
                  kind={kind}
                  message={MESSAGES[kind]}
                  blockId={`block-${kind}-retry`}
                  onRetry={() => retry(kind)}
                />
              </div>
            ))}
          </div>
          <output data-testid="retry-counts">{JSON.stringify(retries)}</output>
        </Tile>

        <Tile id="part-banners" title="Banner">
          <div style={STACK}>
            <div data-testid="part-banner-info">
              <Banner tone="info">この文書は Distill 0.1 で作成されました。</Banner>
            </div>
            <div data-testid="part-banner-warning">
              <Banner tone="warning">
                この文書には Distill 0.2
                以上が必要です。一部のブロックが表示されない場合があります。
              </Banner>
            </div>
          </div>
        </Tile>

        <Tile id="part-tabs-group" title="Tabs">
          <div style={STACK}>
            <div data-testid="part-tabs">
              <Tabs
                id="parts-tabs"
                label="表示の切り替え"
                items={ITEMS}
                value={tab}
                onChange={setTab}
              />
              <div
                role="tabpanel"
                id={choicePanelId("parts-tabs", tab)}
                aria-labelledby={choiceTabId("parts-tabs", tab)}
                tabIndex={0}
                data-testid="part-tabs-panel"
                style={{ padding: 12 }}
              >
                選択中：{ITEMS.find((i) => i.id === tab)?.label}
              </div>
              <output data-testid="tabs-value">{tab}</output>
            </div>
            <div data-testid="part-tabs-few" style={{ maxWidth: 360 }}>
              <Tabs
                id="parts-tabs-few"
                label="少数の切り替え"
                items={FEW_ITEMS}
                value={tabFew}
                onChange={setTabFew}
              />
              <button type="button" data-testid="after-tabs" style={{ minHeight: 44 }}>
                タブの後ろのボタン
              </button>
            </div>
          </div>
        </Tile>

        <Tile id="part-select-group" title="Select">
          <div data-testid="part-select" className="parts-row">
            <Select label="表示の切り替え" items={ITEMS} value={select} onChange={setSelect} />
            <output data-testid="select-value">{select}</output>
          </div>
          {/* Latin labels so the e2e can drive it with type-ahead (arrow keys open the native popup on macOS). */}
          <div data-testid="part-select-latin" className="parts-row" style={{ marginTop: 12 }}>
            <Select label="Fruit" items={FRUITS} value={fruit} onChange={setFruit} />
            <output data-testid="fruit-value">{fruit}</output>
          </div>
        </Tile>
      </div>
    </div>
  );

  return scheme === "dark" ? (
    <div className="dark" data-theme="dark" data-testid="scheme-wrapper">
      {root}
    </div>
  ) : (
    <div data-testid="scheme-wrapper">{root}</div>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
