/**
 * What the Ctrl+P snapshot reads for a ref table inside a section that was never opened on screen
 * (m3.md 3.12: the snapshot shows `printNotLoaded` there). The table has no screen consumer, so the
 * store has no group for it: the snapshot is `loading`, with no rows, no total and `complete: false`,
 * and it does not start a request. D1's `print-table.tsx` turns exactly this state into `printNotLoaded`
 * (see `.devflow/report.md`, "Requests to the parent").
 */
import { describe, expect, test } from "bun:test";
import type { PrintDatasetState } from "../src/types.ts";
import { harness, request } from "./data-helpers.ts";

describe("snapshot of a ref dataset that no screen consumer ever asked for", () => {
  test("loading, no rows, no total, not complete, and nothing is fetched", () => {
    const h = harness({ total: 1000 });
    const consumer = h.store.createConsumer(request({ blockId: "never-opened" }));
    consumer.setPurpose("snapshot");
    const s = consumer.read("snapshot", 500) as PrintDatasetState;
    expect(s.kind).toBe("print");
    expect(s.status).toBe("loading");
    expect(s.rows).toEqual([]);
    expect(s.total).toBe(0);
    expect(s.complete).toBe(false);
    expect(h.fake.calls.length).toBe(0);
  });
});
