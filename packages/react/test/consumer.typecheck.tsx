// Compile-only consumer example (A1): the public API as a user writes it. Checked by `tsc`.
import { useRef, useState } from "react";
import { z } from "zod";
import {
  DistillRenderer,
  defineBlock,
  useDistillPrint,
  type BlockComponentProps,
  type DistillHandle,
  type DistillState,
  type FilterState,
  type FilterValue,
  type ResolvedCondition,
  type ResolvedFilter,
  type Resolver,
  type ResolverQuery,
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
