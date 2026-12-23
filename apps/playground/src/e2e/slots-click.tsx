// `slots` and `onBlockClick` (design v1/m5.md 3.3, 3.4) through the real blocks of <DistillRenderer>, in a browser,
// where error boundaries run. Specs: e2e/tests/slots.spec.ts, e2e/tests/block-click.spec.ts.
// URL: /slots-click.html (a dev-server page like slot-reset.html; it is not in the build's inputs).
// Query: `slots=custom|throw|bare` (bare: the header slot drops `children`), `wrap=label|link` (the renderer inside
// such a host element), `shadow=1` (inside a shadow root), `click=1` (give `onBlockClick`), `throwClick=1` (the handler throws),
// `target=print`, `mode=dashboard|report|slides`, `big=1` (500 rows: virtual table), `rows=1` (no cards on a
// narrow screen), `host=1` (the page area is a host `scrollElement`), `refs=1` (an insight with refs),
// `remote=1` (an https image on an allowed origin; the spec answers the request).
// `window.__sc` records the events. The resolver of `failing` rejects until `window.__sc.heal` is set.
import {
  type BlockClickEvent,
  type BlockErrorSlotProps,
  type BlockHeaderSlotProps,
  type BlockStateSlotProps,
  DistillRenderer,
  type DistillSlots,
  type Mode,
  type Resolver,
} from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

interface Recorded {
  kind: string;
  blockId: string;
  blockType: string;
  index: number | undefined;
  row: Record<string, unknown> | undefined;
  frozen: boolean | undefined;
  ownProto: boolean | undefined;
  native: string;
}

declare global {
  interface Window {
    __sc: {
      clicks: Recorded[];
      renderErrors: string[];
      diagnostics: { code: string; message: string }[];
      heal: boolean;
      /** The `retry` last given to `blockError` for `table-failing`. */
      retry?: (() => void) | undefined;
    };
  }
}
window.__sc = { clicks: [], renderErrors: [], diagnostics: [], heal: false };

const params = new URLSearchParams(location.search);
const big = params.get("big") === "1";

const columns = [
  { key: "region", label: "Region", type: "string" },
  { key: "sales", label: "Sales", type: "number" },
  { key: "__proto__", label: "Proto", type: "string" },
];
// JSON.parse keeps `__proto__` as an ordinary key; an object literal would not.
const rows = Array.from({ length: big ? 500 : 3 }, (_, i) =>
  JSON.parse(`{"region":"r${i}","sales":${1000 - i},"__proto__":"p${i}"}`),
);

const table = (id: string, title: string, dataset: string, more: object = {}) => ({
  id,
  type: "table",
  title,
  dataset,
  props: { columns: ["region"], ...more },
});

const doc = {
  version: "1",
  meta: { title: "slots and clicks", locale: "en-US" },
  datasets: {
    sales: { type: "inline", columns, rows },
    none: { type: "inline", columns, rows: [] },
    slow: { type: "ref", sourceKey: "slow", columns },
    failing: { type: "ref", sourceKey: "failing", columns },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "kpi",
        type: "kpi_grid",
        title: "KPIs",
        description: "Two figures",
        props: {
          items: [
            { label: "A", value: 1 },
            { label: "B", value: 2 },
          ],
        },
      },
      { id: "kpi-none", type: "kpi_grid", title: "No KPIs", props: { items: [] } },
      table("table", "Sales", "sales", {
        columns: ["region", "sales"],
        rowDetail: { columns: ["__proto__"] },
        csv: true,
        ...(params.get("rows") === "1" ? {} : { mobile: "cards" }),
      }),
      table("table-none", "Nothing", "none"),
      table("table-slow", "Slow", "slow"),
      table("table-failing", "Failing", "failing", { mobile: "cards" }),
      table("table-missing", "Missing", "nope"),
      { id: "notes", type: "markdown", title: "Notes", props: { content: "" } },
      { id: "summary", type: "insight", title: "Summary", props: { summary: "Fine." } },
      {
        id: "note",
        type: "callout",
        title: "Note",
        props: { body: "Read this.", reviewStatus: "ai" },
      },
      {
        id: "blocked",
        type: "image",
        props: { src: "https://blocked.example/x.png", alt: "x" },
      },
      { id: "custom", type: "no_such_block", title: "Unknown", props: {} },
      ...(params.get("remote") === "1"
        ? [
            {
              id: "remote",
              type: "image",
              props: { src: "https://img.example/ok.svg", alt: "remote" },
            },
          ]
        : []),
      ...(params.get("refs") === "1"
        ? [
            {
              id: "group",
              type: "grid",
              children: [
                {
                  id: "nested",
                  type: "kpi_grid",
                  title: "Nested",
                  props: { items: [{ label: "C", value: 3 }] },
                },
              ],
            },
            {
              id: "links",
              type: "insight",
              title: "Links",
              props: {
                summary: "See below.",
                refs: [
                  { blockId: "kpi", label: "To KPIs" },
                  { blockId: "table", label: "To the table" },
                  { blockId: "note", label: "To the note" },
                  { blockId: "group", label: "To the group" },
                ],
              },
            },
          ]
        : []),
    ],
  },
};

const resolvers: Record<string, Resolver> = {
  // Never settles, so that the loading display stays. Slides wait for every dataset before they show.
  slow: () =>
    params.get("mode") === "slides"
      ? Promise.resolve({ rows: [], total: 0 })
      : new Promise(() => {}),
  failing: async () => {
    if (!window.__sc.heal) throw new Error("e2e: resolver down");
    return { rows: [{ region: "healed", sales: 1 }], total: 1 };
  },
};

const mark = (name: string, props: { id: string; target: string }) => ({
  "data-slot": name,
  "data-block": props.id,
  "data-target": props.target,
});

const custom: DistillSlots = {
  blockHeader: (props: BlockHeaderSlotProps) => (
    <div {...mark("header", props)} data-level={props.headingLevel} data-title={props.title}>
      {props.children}
    </div>
  ),
  blockLoading: (props: BlockStateSlotProps) => <div {...mark("loading", props)}>host loading</div>,
  blockEmpty: (props: BlockStateSlotProps) => <div {...mark("empty", props)}>host empty</div>,
  blockError: (props: BlockErrorSlotProps) => {
    if (props.id === "table-failing") window.__sc.retry = props.retry;
    return (
      <div {...mark("error", props)}>
        {props.children}
        {props.retry && (
          <button type="button" onClick={props.retry}>
            host retry
          </button>
        )}
      </div>
    );
  },
};

const bare: DistillSlots = {
  blockHeader: (props: BlockHeaderSlotProps) => <div {...mark("header", props)}>host header</div>,
};

const boom = (): never => {
  throw new Error("e2e: slot");
};
const throwing: DistillSlots = {
  blockHeader: boom,
  blockLoading: boom,
  blockEmpty: boom,
  blockError: boom,
};

const slots = params.get("slots");

const record = (event: BlockClickEvent) => {
  const row = event.kind === "kpi_item" ? undefined : event.row;
  window.__sc.clicks.push({
    kind: event.kind,
    blockId: event.blockId,
    blockType: event.blockType,
    index: event.kind === "chart_mark" ? undefined : event.index,
    // `__proto__` would not survive the trip to the test under its own name.
    row:
      row &&
      Object.fromEntries(Object.entries(row).map(([k, v]) => [k === "__proto__" ? "proto" : k, v])),
    frozen: row && Object.isFrozen(row),
    ownProto: row && Object.hasOwn(row, "__proto__"),
    native: event.native.type,
  });
  if (params.get("throwClick") === "1") throw new Error("e2e: click handler");
};

// The host scroll container of `host=1`: it must be in the page before the renderer is given it.
let scroller: HTMLDivElement | undefined;
if (params.get("host") === "1") {
  scroller = document.createElement("div");
  scroller.id = "host-scroller";
  scroller.style.cssText = "height: 600px; overflow: auto";
}

const renderer = (
  <DistillRenderer
    document={doc}
    mode={(params.get("mode") as Mode | null) ?? "dashboard"}
    target={params.get("target") === "print" ? "print" : "screen"}
    resolvers={resolvers}
    csvExport
    reviewBadge
    imageOrigins={["https://img.example"]}
    scrollElement={scroller}
    slots={
      slots === "custom"
        ? custom
        : slots === "throw"
          ? throwing
          : slots === "bare"
            ? bare
            : undefined
    }
    onBlockClick={params.get("click") === "1" ? record : undefined}
    onError={(event) => {
      if (event.kind === "render") window.__sc.renderErrors.push(event.blockId);
      if (event.kind === "diagnostics")
        for (const d of event.diagnostics)
          window.__sc.diagnostics.push({ code: d.code, message: d.message });
    }}
  />
);

const wrap = params.get("wrap");
let container = document.getElementById("root") as HTMLElement;
if (scroller) {
  container.append(scroller);
  container = scroller;
}
if (params.get("shadow") === "1") {
  const inner = document.createElement("div");
  container.attachShadow({ mode: "open" }).append(inner);
  container = inner;
}

createRoot(container).render(
  <StrictMode>
    {wrap === "label" ? (
      <label>{renderer}</label>
    ) : wrap === "link" ? (
      <a href="#host">{renderer}</a>
    ) : (
      renderer
    )}
  </StrictMode>,
);
