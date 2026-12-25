// Compile-only: `rowsResolvers` and its types as a user writes them (m10-rc2.md §3.1). Checked by `tsc`.
import {
  DistillRenderer,
  type DistillRendererProps,
  type Row,
  type RowsResolver,
  type RowsResolverQuery,
  type RowsResolverResult,
} from "../src/index.ts";

const sales: RowsResolver = async (query: RowsResolverQuery): Promise<RowsResolverResult> => {
  const sourceKey: string = query.sourceKey;
  const purpose: "screen" | "print" = query.purpose;
  const signal: AbortSignal = query.signal;
  const rows: Row[] = [{ sourceKey, purpose, aborted: signal.aborted }];
  return { rows };
};

export const rowsResolvers: DistillRendererProps["rowsResolvers"] = { sales };

export const rendered = <DistillRenderer document={{}} rowsResolvers={{ sales }} />;

// A rows resolver is asked for the whole dataset: nothing about pages, sort or filters.
export function noPaging(query: RowsResolverQuery) {
  // @ts-expect-error the renderer sorts the rows it gets
  void query.sort;
  // @ts-expect-error the renderer filters the rows it gets
  void query.filters;
}
