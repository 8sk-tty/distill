// Compile-only consumer example (A1): the public API as a user writes it. Checked by `tsc`.
import { useRef, useState } from "react";
import { z } from "zod";
import {
  DistillRenderer,
  defineBlock,
  useDistillPrint,
  type ApplyBlockEditResult,
  type BlockComponentProps,
  type BlockEdit,
  type CursorResolver,
  type CursorResolverQuery,
  type CursorResolverResult,
  type DistillHandle,
  type DistillRendererProps,
  type DistillState,
  type DocumentTheme,
  type FilterState,
  type FilterValue,
  type PalettePreset,
  type RendererDiagnosticCode,
  type ResolvedCondition,
  type ResolvedFilter,
  type Resolver,
  type ResolverQuery,
  type ReviewStatus,
} from "../src/index.ts";

const FunnelProps = z.strictObject({
  steps: z.array(z.strictObject({ label: z.string(), value: z.number() })),
});

function Funnel({
  block,
  format,
  reportSettled,
}: BlockComponentProps<z.output<typeof FunnelProps>>) {
  reportSettled("success");
  return (
    <ol>
      {block.props.steps.map((s) => (
        <li key={s.label}>
          {s.label}: {format.number(s.value)}
        </li>
      ))}
    </ol>
  );
}

const funnel = defineBlock({ name: "funnel", props: FunnelProps, component: Funnel });

const fetchOrders: Resolver = async ({ page, pageSize, sort, signal }) => {
  const res = await fetch(
    `/api/orders?page=${page}&size=${pageSize}&sort=${JSON.stringify(sort ?? [])}`,
    { signal },
  );
  return (await res.json()) as {
    rows: Record<string, string | number | boolean | null>[];
    total: number;
  };
};

// v0.2: a resolver rejects what it does not know, so later enum additions are safe (ADR 0002 B).
function toWhere(c: ResolvedCondition): string {
  switch (c.op) {
    case "eq":
      return `${c.field} = ${c.value}`;
    case "in":
      return `${c.field} in ${c.value.join(",")}`;
    case "range":
      return `${c.value.gte ?? ""} <= ${c.field} < ${c.value.lt ?? ""}`;
    case "contains":
      return `${c.field} like ${c.value}`;
    default:
      throw new Error("unknown op");
  }
}

export function describeQuery({ purpose, filters }: ResolverQuery): string {
  switch (purpose) {
    case "screen":
    case "print":
    case "export": {
      const list: ResolvedFilter[] = filters ?? [];
      return list.map((f) => f.conditions.map(toWhere).join(" or ")).join(" and ");
    }
    default:
      throw new Error("unknown purpose");
  }
}

const period: FilterValue = { from: "2026-01-01" };
const initialFilters: FilterState = { period, region: "east", tags: ["a"] };
export const withFilters: DistillState = { switch: {}, sort: {}, filters: initialFilters };

// v0.3: a cursor resolver reads the page after `cursor`; `nextCursor: null` ends the data.
const readOrders: CursorResolver = async (
  query: CursorResolverQuery,
): Promise<CursorResolverResult> => {
  const res = await fetch(`/api/orders?after=${query.cursor ?? ""}&size=${query.pageSize}`, {
    signal: query.signal,
  });
  const body = (await res.json()) as { rows: CursorResolverResult["rows"]; next: string | null };
  return { rows: body.rows, nextCursor: body.next, total: undefined };
};

const preset: PalettePreset = "default";
const documentTheme: DocumentTheme = { palette: preset, colorScheme: "auto" };
const reviewed: ReviewStatus = "reviewed";
const edit: BlockEdit = { op: "markReviewed", blockId: "insight-1" };
export const outcome = (result: ApplyBlockEditResult) => result.ok;
export const diagnosticCodes: RendererDiagnosticCode[] = [
  "palette_invalid",
  "message_invalid",
  "image_src_blocked",
  "image_load_failed",
  "kpi_comparisons_truncated",
  "chart_value_skipped",
  "chart_annotation_unmatched",
  "series_state_invalid",
  "section_state_invalid",
  "table_group_ref_limited",
  "table_subtotal_unmatched",
  "cursor_invalid",
  "cursor_repeated",
  "edit_handler_missing",
];

// Every v0.3 prop, in the shape a consumer writes it.
export const v03Props: DistillRendererProps = {
  document: {},
  palette: ["#2563eb", "#16a34a"],
  colorScheme: "auto",
  allowDocumentTheme: false,
  messages: { empty: "Nothing here" },
  density: "compact",
  dir: "auto",
  imageOrigins: ["https://cdn.example.com"],
  cursorResolvers: { orders: readOrders },
  editable: true,
  onBlockEdit: async (e: BlockEdit) => {
    console.log(e.op, e.blockId, documentTheme, reviewed);
  },
  reviewBadge: true,
};
export const paletteByName: DistillRendererProps = { document: {}, palette: preset };

// v0.3 state: hidden chart series and closed sections, by block id.
export const v03State: DistillState = {
  switch: {},
  sort: {},
  hiddenSeries: { revenue: ["north"] },
  openSections: { details: false },
};
export const editFor = edit;

export function Example({ doc }: { doc: unknown }) {
  const ref = useRef<DistillHandle>(null);
  const { print, status } = useDistillPrint(ref);
  const [state, setState] = useState<DistillState>({ switch: {}, sort: {} });
  return (
    <>
      <button type="button" disabled={status !== "idle"} onClick={() => void print()}>
        印刷
      </button>
      <DistillRenderer
        ref={ref}
        document={doc}
        mode="dashboard"
        target="screen"
        theme="shadcn"
        resolvers={{ orders: fetchOrders }}
        blocks={[funnel]}
        locale="ja-JP"
        onReady={({ errors }) => console.log("ready", errors)}
        onError={(e) => {
          if (e.kind === "resolver") console.error(e.sourceKey, e.error);
        }}
        state={state}
        onStateChange={setState}
        readyTimeout={10_000}
        csvExport
      />
    </>
  );
}
