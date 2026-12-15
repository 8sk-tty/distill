// The onBlockEdit host of the e2e page (editable=1): applies each edit to the document the page shows.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BlockEdit } from "@8sk-tty/distill";
import { makeEditHost, type EditRecord } from "../src/e2e/edit-host.ts";

// m3-insight-edit has an insight (insight-ai) and a callout (callout-ai), both still at reviewStatus "ai".
const doc: unknown = JSON.parse(
  readFileSync(join(import.meta.dir, "../../../samples/clean/m3-insight-edit.json"), "utf8"),
);
const callout = (body: string): BlockEdit => ({
  op: "edit",
  blockId: "callout-ai",
  callout: { body },
});
const review: BlockEdit = { op: "markReviewed", blockId: "insight-ai" };

type Block = { id?: string; props?: Record<string, unknown>; children?: Block[] };
function props(d: unknown, id: string): Record<string, unknown> | undefined {
  const find = (b: Block): Block | undefined =>
    b.id === id ? b : b.children?.map(find).find((x) => x !== undefined);
  return find((d as { root: Block }).root)?.props;
}

function setup(options: { delayMs?: number; fail?: boolean } = {}) {
  const shown = { current: doc };
  const log: EditRecord[] = [];
  // like React state: the page only re-renders (and so only refreshes `shown`) later, which these tests never do
  const applied: unknown[] = [];
  const host = makeEditHost({
    shown,
    onApplied: (next) => applied.push(next),
    delayMs: options.delayMs ?? 0,
    fail: options.fail ?? false,
    log,
  });
  return { shown, log, applied, host };
}

describe("makeEditHost", () => {
  test("an applied edit moves the shown document and is logged as ok", async () => {
    const { shown, log, host, applied } = setup();
    await host(callout("Edited"));
    expect(props(shown.current, "callout-ai")?.body).toBe("Edited");
    expect(applied).toEqual([shown.current]);
    expect(log).toEqual([{ edit: callout("Edited"), ok: true }]);
  });

  test("two overlapping edits both land (the second applies to the first one's result)", async () => {
    const { shown, host, log } = setup({ delayMs: 5 });
    await Promise.all([host(callout("Edited")), host(review)]);
    expect(props(shown.current, "callout-ai")?.body).toBe("Edited");
    expect(props(shown.current, "insight-ai")?.reviewStatus).toBe("reviewed");
    expect(log.map((l) => l.ok)).toEqual([true, true]);
  });

  test("two edits of the same block: the later one wins, nothing is dropped", async () => {
    const { shown, host } = setup({ delayMs: 5 });
    await Promise.all([host(callout("First")), host(callout("Second"))]);
    expect(props(shown.current, "callout-ai")?.body).toBe("Second");
  });

  test("fail rejects, logs the reason and leaves the document alone", async () => {
    const { shown, log, host, applied } = setup({ fail: true });
    await expect(host(callout("Edited"))).rejects.toThrow("editFail=1");
    expect(shown.current).toBe(doc);
    expect(applied).toHaveLength(0);
    expect(log).toEqual([{ edit: callout("Edited"), ok: false, reason: "editFail" }]);
  });

  test("an edit applyBlockEdit refuses rejects, is logged with its reason and changes nothing", async () => {
    const { shown, log, host } = setup();
    const missing: BlockEdit = { op: "markReviewed", blockId: "no-such-block" };
    await expect(host(missing)).rejects.toThrow("applyBlockEdit refused the edit: block_not_found");
    expect(shown.current).toBe(doc);
    expect(log).toEqual([{ edit: missing, ok: false, reason: "block_not_found" }]);
  });
});
