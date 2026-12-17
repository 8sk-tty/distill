// Mock for `paging: "cursor"` datasets in the Playground preview: generated rows served page by page, the cursor
// being the offset of the next row. Sort and filters are ignored, as in `mockResolver` (samples.ts).
import type { CursorResolver, Row } from "@8sk-tty/distill";

const CURSOR = /^o:(\d+)$/;

/** Serves rows `rowAt(0)` … `rowAt(total - 1)`; `nextCursor` is null after the last page. */
export function mockCursorResolver(rowAt: (i: number) => Row, total: number): CursorResolver {
  return async ({ cursor, pageSize, signal }) => {
    if (signal.aborted) throw new DOMException("aborted", "AbortError");
    let start = 0;
    if (cursor !== undefined) {
      const m = CURSOR.exec(cursor);
      if (!m) throw new Error(`unknown cursor: ${cursor}`);
      start = Number(m[1]);
    }
    const end = Math.min(start + Math.max(pageSize, 1), total);
    const rows: Row[] = [];
    for (let i = start; i < end; i++) rows.push(rowAt(i));
    return { rows, nextCursor: end < total ? `o:${end}` : null, total };
  };
}
