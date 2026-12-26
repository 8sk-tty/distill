import type { CursorResolver, CursorResolverQuery, Row, RowsResolver } from "@8sk-tty/distill";

// The APIs below are stand-ins: replace them with your own client. None of them can sort or filter,
// so the cursor examples throw when asked to, instead of showing rows that do not match. If your API
// can, pass `sort` and `filters` to it. If it cannot, set `sortable: false` on the columns, bind no
// filter, and use no `defaultSort`, `groupBy`, `state.sort` or `repeat` on that dataset (each of them
// sends a sort or a filter), or use `paging: "none"`.
function refuseSortAndFilters({ sort, filters }: Pick<CursorResolverQuery, "sort" | "filters">) {
  if (sort?.length || filters?.length) throw new Error("this API cannot sort or filter");
}
declare function listInvoices(params: {
  offset: number;
  limit: number; // at most 50
  signal: AbortSignal;
}): Promise<{ items: Row[]; total: number }>;
declare function listEvents(params: {
  pageToken: string | undefined;
  maxResults: number;
  signal: AbortSignal;
}): Promise<{ items: Row[]; nextPageToken?: string }>;
declare function listMembers(params: {
  page: number;
  perPage: number;
  signal: AbortSignal;
}): Promise<{ items: Row[]; hasNext: boolean }>;
declare function listRegions(params: { signal: AbortSignal }): Promise<Row[]>;

export const cursorResolvers = {
  // At most 50 rows per call: the cursor is the next offset. The library calls until it has a page.
  invoices: async ({ cursor, sort, filters, signal }) => {
    refuseSortAndFilters({ sort, filters });
    const offset = Number(cursor ?? 0);
    const { items, total } = await listInvoices({ offset, limit: 50, signal });
    const next = offset + items.length;
    return {
      rows: items,
      total,
      nextCursor: items.length > 0 && next < total ? String(next) : null,
    };
  },
  // A next-page token: pass it on as it is.
  events: async ({ cursor, sort, filters, signal }) => {
    refuseSortAndFilters({ sort, filters });
    const res = await listEvents({ pageToken: cursor, maxResults: 500, signal });
    return { rows: res.items, nextCursor: res.nextPageToken || null };
  },
  // No total, only "there is more": the cursor is the next page number.
  members: async ({ cursor, sort, filters, signal }) => {
    refuseSortAndFilters({ sort, filters });
    const page = Number(cursor ?? 1);
    const { items, hasNext } = await listMembers({ page, perPage: 100, signal });
    return { rows: items, nextCursor: hasNext ? String(page + 1) : null };
  },
} satisfies Record<string, CursorResolver>;

export const rowsResolvers = {
  // All rows at once (`paging: "none"`). The Renderer sorts and filters them.
  regions: async ({ signal }) => ({ rows: await listRegions({ signal }) }),
} satisfies Record<string, RowsResolver>;
