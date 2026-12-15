import { describe, expect, test } from "bun:test";
import type { BlockNode } from "@8sk-tty/distill-schema";
import {
  candidateLabel,
  candidatesOf,
  chooseControl,
  currentCandidateText,
  defaultPrintAs,
  isStaticOutput,
  printAsOf,
  resolveSwitch,
  selectedCandidate,
} from "../src/containers/switch-logic.ts";
import { invalidNode, okNode } from "./layout-helpers.ts";

describe("candidateLabel / candidatesOf", () => {
  test("label is the child title, else its id", () => {
    expect(candidateLabel(okNode("q3", { title: "Q3" }))).toBe("Q3");
    expect(candidateLabel(okNode("q4"))).toBe("q4");
  });
  test("an invalid node uses its title / id, and its path when it has neither", () => {
    expect(candidateLabel(invalidNode("root.children[1]", { id: "x", title: "T" }))).toBe("T");
    expect(candidateLabel(invalidNode("root.children[1]", { id: "x" }))).toBe("x");
    expect(candidateLabel(invalidNode("root.children[1]"))).toBe("root.children[1]");
  });
  test("candidates keep order; ids are block ids (path for an invalid node without id)", () => {
    const list = candidatesOf([
      okNode("a", { title: "A" }),
      invalidNode("root.children[1]"),
      okNode("c"),
    ]);
    expect(list.map((c) => [c.id, c.label, c.usable])).toEqual([
      ["a", "A", true],
      ["root.children[1]", "root.children[1]", false],
      ["c", "c", true],
    ]);
  });
  test("a duplicate id (the parser invalidates both blocks but keeps the id): the later candidate uses its path", () => {
    const first = invalidNode("root.children[0]", { id: "dup" });
    const second = invalidNode("root.children[1]", { id: "dup" });
    const list = candidatesOf([first, okNode("x"), second]);
    expect(list.map((c) => c.id)).toEqual(["dup", "x", "root.children[1]"]);
    expect(new Set(list.map((c) => c.id)).size).toBe(3);
    // labels still show the block's own name
    expect(list.map((c) => c.label)).toEqual(["dup", "x", "dup"]);
  });
  test("without duplicates every id is kept as is (state.switch values do not change)", () => {
    expect(
      candidatesOf([okNode("a"), okNode("b"), invalidNode("p", { id: "c" })]).map((c) => c.id),
    ).toEqual(["a", "b", "c"]);
  });
  test("candidates come from the filtered children: hidden blocks never get here (R3)", () => {
    expect(candidatesOf([])).toEqual([]);
  });
});

describe("selectedCandidate (state > defaultValue > first usable)", () => {
  const list = candidatesOf([okNode("a"), okNode("b"), okNode("c")]);
  test("a selection in state wins", () => {
    expect(selectedCandidate(list, "c", "b")?.id).toBe("c");
  });
  test("no state: defaultValue", () => {
    expect(selectedCandidate(list, undefined, "b")?.id).toBe("b");
  });
  test("no state, no defaultValue: the first candidate", () => {
    expect(selectedCandidate(list, undefined, undefined)?.id).toBe("a");
  });
  test("an unknown defaultValue falls back to the first", () => {
    expect(selectedCandidate(list, undefined, "zzz")?.id).toBe("a");
  });
  test("a stale selection (candidate gone or hidden) falls back to defaultValue, then the first", () => {
    expect(selectedCandidate(list, "gone", "b")?.id).toBe("b");
    expect(selectedCandidate(list, "gone", undefined)?.id).toBe("a");
    expect(selectedCandidate(list, "gone", "also-gone")?.id).toBe("a");
  });
  test("an empty switch has no selection", () => {
    expect(selectedCandidate([], "a", "a")).toBeUndefined();
  });
  test("invalid candidates: the fallback is the first USABLE candidate (parser: switch_default_not_found)", () => {
    const withBad = candidatesOf([
      invalidNode("root.children[0]", { id: "bad" }),
      okNode("ok1"),
      okNode("ok2"),
    ]);
    expect(selectedCandidate(withBad, undefined, undefined)?.id).toBe("ok1");
    expect(selectedCandidate(withBad, undefined, "bad")?.id).toBe("ok1"); // defaultValue must be usable
    expect(selectedCandidate(withBad, "bad", undefined)?.id).toBe("bad"); // an explicit pick still shows its fallback
  });
  test("only invalid candidates: the first one", () => {
    const onlyBad = candidatesOf([invalidNode("p0", { id: "x" }), invalidNode("p1", { id: "y" })]);
    expect(selectedCandidate(onlyBad, undefined, undefined)?.id).toBe("x");
  });
});

describe("defaultPrintAs (design ch.9 table; uses the DECLARED control)", () => {
  test("tabs with 5 or fewer candidates: all", () => {
    for (const n of [0, 1, 2, 5]) expect(defaultPrintAs("tabs", n)).toBe("all");
  });
  test("tabs with 6 or more candidates: current", () => {
    for (const n of [6, 7, 20]) expect(defaultPrintAs("tabs", n)).toBe("current");
  });
  test("select: current, whatever the count", () => {
    for (const n of [1, 2, 5, 6, 20]) expect(defaultPrintAs("select", n)).toBe("current");
  });
  test("segmented counts as tabs", () => {
    expect(defaultPrintAs("segmented", 3)).toBe("all");
    expect(defaultPrintAs("segmented", 6)).toBe("current");
  });
  test("an explicit printAs wins, including hide", () => {
    expect(printAsOf({ control: "tabs", printAs: "hide" }, 2)).toBe("hide");
    expect(printAsOf({ control: "tabs", printAs: "current" }, 2)).toBe("current");
    expect(printAsOf({ control: "select", printAs: "all" }, 2)).toBe("all");
    expect(printAsOf({ control: "select" }, 2)).toBe("current");
    expect(printAsOf({ control: "tabs" }, 6)).toBe("current");
  });
});

describe("chooseControl", () => {
  test("tabs by default; segmented is rendered as tabs", () => {
    expect(chooseControl("tabs", "wide")).toBe("tabs");
    expect(chooseControl("segmented", "wide")).toBe("tabs");
    expect(chooseControl("select", "wide")).toBe("select");
  });
  test("narrow is a select whatever the control says", () => {
    expect(chooseControl("tabs", "narrow")).toBe("select");
    expect(chooseControl("segmented", "narrow")).toBe("select");
    expect(chooseControl("select", "narrow")).toBe("select");
  });
  test("medium and wide keep the declared control", () => {
    expect(chooseControl("tabs", "medium")).toBe("tabs");
    expect(chooseControl("tabs", "print")).toBe("tabs");
  });
});

describe("isStaticOutput (nothing to operate: report and print)", () => {
  test("report on screen, and any print target, are static", () => {
    expect(isStaticOutput("report", "screen")).toBe(true);
    expect(isStaticOutput("report", "print")).toBe(true);
    expect(isStaticOutput("dashboard", "print")).toBe(true);
  });
  test("the dashboard on screen is interactive", () => {
    expect(isStaticOutput("dashboard", "screen")).toBe(false);
  });
});

describe("currentCandidateText", () => {
  test("substitutes {label} inline", () => {
    expect(currentCandidateText("表示中：{label}", "東京")).toBe("表示中：東京");
    expect(currentCandidateText("Showing: {label}", "Tokyo")).toBe("Showing: Tokyo");
  });
  test("a label containing $ patterns is inserted literally", () => {
    expect(currentCandidateText("表示中：{label}", "$& $1")).toBe("表示中：$& $1");
  });
});

describe("resolveSwitch: the candidates follow `order` like grid cells", () => {
  const ids = (output: ReturnType<typeof resolveSwitch>) => output?.candidates.map((c) => c.id);
  const resolve = (kids: BlockNode[], mode: "dashboard" | "report", tier: "wide" | "print") =>
    resolveSwitch({
      childNodes: kids,
      allChildren: kids,
      mode,
      tier,
      // As the renderer decides it: a report (on screen too) and every print are static.
      isStatic: isStaticOutput(mode, tier === "print" ? "print" : "screen"),
      props: { control: "tabs", printAs: "all" },
      stateId: undefined,
    });

  describe("a candidate that is dropped (a grid with nothing in it) takes no slot", () => {
    const kids = [
      okNode("gone", { type: "grid", layout: { report: { order: 1 } } }),
      okNode("a"),
      okNode("b", { layout: { report: { order: 0 } } }),
    ];
    test("it cannot move a drawn candidate beside ones without `order`", () => {
      expect(ids(resolve(kids, "report", "wide"))).toEqual(["a", "b"]);
    });
    test("the report screen and print show the same sequence", () => {
      expect(ids(resolve(kids, "report", "print"))).toEqual(ids(resolve(kids, "report", "wide")));
    });
  });

  // A nested switch with `printAs: "hide"` is drawn on a dashboard screen and dropped in print. It
  // must not change how the candidates drawn in both are sorted: the dashboard screen sorts by
  // `layout.dashboard.order` and print by `layout.report.order` (equal here), over the same set.
  describe("a nested switch with printAs hide, drawn on the dashboard only", () => {
    const order = (n: number) => ({ dashboard: { order: n }, report: { order: n } });
    const kids = [
      okNode(
        "s",
        { type: "switch", props: { control: "tabs", printAs: "hide" }, layout: order(2) },
        [okNode("s1")],
      ),
      okNode("a"),
      okNode("b", { layout: order(1) }),
    ];
    test("the dashboard screen still offers it, in its place", () => {
      expect(ids(resolve(kids, "dashboard", "wide"))).toEqual(["b", "a", "s"]);
    });
    test("print drops it, and the others keep the order of the screen", () => {
      expect(ids(resolve(kids, "dashboard", "print"))).toEqual(["b", "a"]);
    });
    test("in a report it is dropped on screen too, and takes no slot", () => {
      expect(ids(resolve(kids, "report", "wide"))).toEqual(["a", "b"]);
      expect(ids(resolve(kids, "report", "print"))).toEqual(["a", "b"]);
    });
  });
});
