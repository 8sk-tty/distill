/** `hiddenSeries` / `openSections` in the state (M3 C2a): helpers, the check against the document, the diagnostics. */
import { describe, expect, test } from "bun:test";
import { safeParseDocument, type BlockNode } from "@8sk-tty/distill-schema";
import {
  applyHiddenSeries,
  applyProvisionalEdit,
  EMPTY_STATE,
  emptyProvisionalEdits,
  hiddenSeriesOf,
  openSectionOf,
  sanitizeStateExtras,
} from "../src/renderer/state.ts";
import type { DistillState } from "../src/types.ts";

function parseRoot(): BlockNode {
  const parsed = safeParseDocument({
    version: "1",
    meta: { title: "t" },
    datasets: {
      d: {
        type: "inline",
        columns: [
          { key: "x", type: "string" },
          { key: "n", type: "number" },
        ],
        rows: [],
      },
    },
    root: {
      id: "root",
      type: "grid",
      children: [
        {
          id: "sec",
          type: "section",
          title: "S",
          children: [
            {
              id: "ch",
              type: "chart",
              dataset: "d",
              props: { chartType: "bar", x: "x", series: [{ field: "n" }] },
            },
          ],
        },
        { id: "note", type: "markdown", props: { content: "x" } },
      ],
    },
  });
  if (!parsed.success) throw new Error(JSON.stringify(parsed.diagnostics));
  return parsed.document.root;
}

const withExtras = (extras: Record<string, unknown>): DistillState =>
  ({ ...EMPTY_STATE, ...extras }) as DistillState;

describe("hiddenSeries helpers", () => {
  test("applyHiddenSeries sets, replaces and removes; same object when nothing changes", () => {
    const a = applyHiddenSeries(EMPTY_STATE, "ch", ["north"]);
    expect(a.hiddenSeries).toEqual({ ch: ["north"] });
    expect(applyHiddenSeries(a, "ch", ["north"])).toBe(a);
    expect(applyHiddenSeries(a, "ch", ["north", "south"]).hiddenSeries).toEqual({
      ch: ["north", "south"],
    });
    expect(applyHiddenSeries(a, "ch", []).hiddenSeries).toEqual({});
    expect(applyHiddenSeries(EMPTY_STATE, "ch", [])).toBe(EMPTY_STATE);
  });

  test("hiddenSeriesOf is empty for a missing or malformed entry, and stable", () => {
    expect(hiddenSeriesOf(EMPTY_STATE, "ch")).toEqual([]);
    expect(hiddenSeriesOf(EMPTY_STATE, "ch")).toBe(hiddenSeriesOf(EMPTY_STATE, "other"));
    expect(hiddenSeriesOf(withExtras({ hiddenSeries: { ch: [1] } }), "ch")).toEqual([]);
    expect(hiddenSeriesOf(withExtras({ hiddenSeries: { ch: ["a"] } }), "ch")).toEqual(["a"]);
  });
});

describe("openSectionOf", () => {
  test("state wins; otherwise the block's default", () => {
    expect(openSectionOf(EMPTY_STATE, "sec", true)).toBe(true);
    expect(openSectionOf(EMPTY_STATE, "sec", false)).toBe(false);
    expect(openSectionOf(withExtras({ openSections: { sec: false } }), "sec", true)).toBe(false);
    expect(openSectionOf(withExtras({ openSections: { sec: "yes" } }), "sec", true)).toBe(true);
  });
});

describe("sanitizeStateExtras", () => {
  const root = parseRoot();

  test("a state without the new fields is returned as is, with no diagnostics", () => {
    const result = sanitizeStateExtras(EMPTY_STATE, root);
    expect(result.state).toBe(EMPTY_STATE);
    expect(result.diagnostics).toEqual([]);
  });

  test("a valid state is the same object", () => {
    const state = withExtras({ hiddenSeries: { ch: ["a"] }, openSections: { sec: false } });
    const result = sanitizeStateExtras(state, root);
    expect(result.state).toBe(state);
    expect(result.diagnostics).toEqual([]);
  });

  test("series_state_invalid: an unknown id, a block that is not a chart, a malformed list", () => {
    const state = withExtras({
      hiddenSeries: { ch: ["a"], ghost: ["a"], note: ["a"], bad: [1, 2] },
    });
    const { state: clean, diagnostics } = sanitizeStateExtras(state, root);
    expect(clean.hiddenSeries).toEqual({ ch: ["a"] });
    expect(diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["series_state_invalid", ["state", "hiddenSeries", "ghost"]],
      ["series_state_invalid", ["state", "hiddenSeries", "note"]],
      ["series_state_invalid", ["state", "hiddenSeries", "bad"]],
    ]);
    // the input is not changed
    expect(Object.keys(state.hiddenSeries ?? {})).toHaveLength(4);
  });

  test("section_state_invalid: an unknown id, a block that is not a section, a non-boolean", () => {
    const state = withExtras({ openSections: { sec: true, ghost: true, ch: true, bad: "yes" } });
    const { state: clean, diagnostics } = sanitizeStateExtras(state, root);
    expect(clean.openSections).toEqual({ sec: true });
    expect(diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["section_state_invalid", ["state", "openSections", "ghost"]],
      ["section_state_invalid", ["state", "openSections", "ch"]],
      ["section_state_invalid", ["state", "openSections", "bad"]],
    ]);
  });

  test("a value that is not an object is dropped whole, path without an id", () => {
    const { state: clean, diagnostics } = sanitizeStateExtras(
      withExtras({ hiddenSeries: ["ch"], openSections: 3 }),
      root,
    );
    expect("hiddenSeries" in clean).toBe(false);
    expect("openSections" in clean).toBe(false);
    expect(diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["series_state_invalid", ["state", "hiddenSeries"]],
      ["section_state_invalid", ["state", "openSections"]],
    ]);
  });

  test("diagnostics are warnings that name the problem", () => {
    const { diagnostics } = sanitizeStateExtras(
      withExtras({ openSections: { ghost: true } }),
      root,
    );
    expect(diagnostics[0]?.severity).toBe("warning");
    expect(diagnostics[0]?.message).toContain("ghost");
  });
});

describe("provisional edits (cleared by a new document version)", () => {
  const edit = { op: "markReviewed", blockId: "ins" } as const;

  test("set, read and clear one block's edit", () => {
    const empty = emptyProvisionalEdits(1);
    const set = applyProvisionalEdit(empty, 1, "ins", edit);
    expect(set.edits.get("ins")).toBe(edit);
    const cleared = applyProvisionalEdit(set, 1, "ins", undefined);
    expect(cleared.edits.size).toBe(0);
    // clearing what is not there changes nothing
    expect(applyProvisionalEdit(empty, 1, "ins", undefined)).toBe(empty);
  });

  test("a new document version drops every edit", () => {
    const set = applyProvisionalEdit(emptyProvisionalEdits(1), 1, "ins", edit);
    const next = applyProvisionalEdit(set, 2, "other", undefined);
    expect(next.version).toBe(2);
    expect(next.edits.size).toBe(0);
    const again = applyProvisionalEdit(set, 2, "other", edit);
    expect([...again.edits.keys()]).toEqual(["other"]);
  });
});
