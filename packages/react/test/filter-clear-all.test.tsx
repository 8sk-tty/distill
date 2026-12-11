/** "Clear all" is one change: the parent hears about it once. */
import { describe, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as filterBar from "../src/filters/bar.tsx";
import { createFormatters, messages } from "../src/i18n/index.ts";
import { FilterBarSlot } from "../src/renderer/body.tsx";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type { DistillState, FilterValue } from "../src/types.ts";

const SAMPLE = join(import.meta.dir, "../../../samples/clean/filters-dashboard.json");
const document = () => JSON.parse(readFileSync(SAMPLE, "utf8"));
const CHOSEN = { region: ["North"], channel: "Retail", q: "Premium" };

/** The handler of the "Clear all" button, found in the element tree the bar returned. */
function clearAllOf(node: ReactNode): (() => void) | undefined {
  if (Array.isArray(node)) return node.map(clearAllOf).find(Boolean);
  if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) return undefined;
  if (node.props.children === messages.en.filterClearAll) return node.props.onClick;
  return clearAllOf(node.props.children);
}

/** Renders on the server and returns the "Clear all" handler of the bar that was drawn. */
function renderForClearAll(render: () => void): () => void {
  const original = filterBar.FilterBar;
  let tree: ReactNode;
  const spy = spyOn(filterBar, "FilterBar").mockImplementation((props) => (tree = original(props)));
  try {
    render();
  } finally {
    spy.mockRestore();
  }
  const handler = clearAllOf(tree);
  if (!handler) throw new Error('no "Clear all" button');
  return handler;
}

describe("clear all", () => {
  // A server render ignores later state updates, so this sees exactly what the parent is told.
  test("the renderer reports the cleared state once", () => {
    const reported: DistillState[] = [];
    const clearAll = renderForClearAll(() =>
      renderToStaticMarkup(
        <DistillRenderer
          document={document()}
          locale="en-US"
          defaultState={{ filters: CHOSEN }}
          onStateChange={(state) => reported.push(state)}
        />,
      ),
    );
    clearAll();
    expect(reported).toHaveLength(1);
    expect(reported[0]?.filters).toMatchObject({ region: [], channel: "", q: "" });
  });

  test("a bar without the batch setter clears the filters one by one", () => {
    const parsed = safeParseDocument(document());
    if (!parsed.success) throw new Error("fixture does not parse");
    const calls: [string, FilterValue][] = [];
    const clearAll = renderForClearAll(() =>
      renderToStaticMarkup(
        <FilterBarSlot
          document={parsed.document}
          values={CHOSEN}
          setFilter={(id, value) => calls.push([id, value])}
          tier="wide"
          formatters={createFormatters({ locale: "en-US", meta: parsed.document.meta })}
          messages={messages.en}
        />,
      ),
    );
    clearAll();
    expect(calls).toEqual([
      ["region", []],
      ["channel", ""],
      ["q", ""],
    ]);
  });
});
