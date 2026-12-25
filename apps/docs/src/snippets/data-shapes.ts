import type { CursorResolver, Row, RowsResolver } from "@8sk-tty/distill";

// The APIs below are stand-ins: replace them with your own client. None of these examples passes
// `sort` or `filters` on. If your API can sort and filter, pass them; if it cannot, set
// `sortable: false` on the columns and bind no filter to the dataset.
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
  invoices: async ({ cursor, signal }) => {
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
  events: async ({ cursor, signal }) => {
    const res = await listEvents({ pageToken: cursor, maxResults: 500, signal });
    return { rows: res.items, nextCursor: res.nextPageToken || null };
  },
  // No total, only "there is more": the cursor is the next page number.
  members: async ({ cursor, signal }) => {
    const page = Number(cursor ?? 1);
    const { items, hasNext } = await listMembers({ page, perPage: 100, signal });
    return { rows: items, nextCursor: hasNext ? String(page + 1) : null };
  },
} satisfies Record<string, CursorResolver>;

export const rowsResolvers = {
  // All rows at once (`paging: "none"`). The Renderer sorts and filters them.
  regions: async ({ signal }) => ({ rows: await listRegions({ signal }) }),
} satisfies Record<string, RowsResolver>;
