import { describe, expect, test } from "bun:test";
import * as root from "../src/index.ts";
import { applyBlockEdit, safeParseDocument, type BlockEdit } from "../src/index.ts";

type Obj = Record<string, unknown>;

function deepFreeze<T>(v: T): T {
  if (v !== null && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) deepFreeze(x);
  }
  return v;
}

const insight = (extra: Obj = {}, props: Obj = {}): Obj => ({
  id: "i",
  type: "insight",
  "x-owner": "team-a",
  props: {
    summary: "Sales **rose**.",
    highlights: [{ text: "Up 5%" }],
    concerns: null,
    "x-note": 1,
    ...props,
  },
  ...extra,
});

const callout = (props: Obj = {}): Obj => ({
  id: "c",
  type: "callout",
  props: { tone: "warning", body: "Check the data.", ...props },
});

const doc = (children: Obj[], extra: Obj = {}): Obj => ({
  version: "1",
  meta: { title: "t" },
  "x-saved-by": "app",
  root: { id: "root", type: "grid", children },
  ...extra,
});

const BASE = (): Obj =>
  doc([{ id: "m", type: "markdown", props: { content: "x" } }, insight(), callout()]);

const find = (document: unknown, id: string): Obj | undefined => {
  const seek = (node: Obj): Obj | undefined => {
    if (node.id === id) return node;
    for (const child of (node.children as Obj[] | undefined) ?? []) {
      const hit = seek(child);
      if (hit) return hit;
    }
    return undefined;
  };
  return seek((document as Obj).root as Obj);
};
const propsOf = (document: unknown, id: string) => find(document, id)?.props as Obj;

const editInsight = (
  blockId: string,
  summary: string,
  highlights: string[] = [],
  concerns: string[] = [],
): BlockEdit => ({ op: "edit", blockId, insight: { summary, highlights, concerns } });

function ok(r: ReturnType<typeof applyBlockEdit>) {
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}`);
  return r;
}

describe("applyBlockEdit: edit an insight", () => {
  test("saves the new text as markdown, keeps the original, marks it edited", () => {
    const input = deepFreeze(BASE());
    const r = ok(applyBlockEdit(input, editInsight("i", "New summary", ["A", "B"], ["Risk"])));
    expect(r.changed).toBe(true);
    expect(r.warnings).toEqual([]);
    expect(propsOf(r.document, "i")).toEqual({
      summary: "New summary",
      highlights: [{ text: "A" }, { text: "B" }],
      concerns: [{ text: "Risk" }],
      format: "markdown",
      reviewStatus: "edited",
      original: {
        summary: "Sales **rose**.",
        highlights: [{ text: "Up 5%" }],
        concerns: null,
      },
      "x-note": 1,
    });
  });

  test("the input is never mutated (deep-frozen input, no throw)", () => {
    const input = deepFreeze(BASE());
    const before = JSON.stringify(input);
    ok(applyBlockEdit(input, editInsight("i", "New")));
    ok(applyBlockEdit(input, { op: "markReviewed", blockId: "i" }));
    expect(JSON.stringify(input)).toBe(before);
  });

  test("only the changed path is copied: the rest of the document is shared", () => {
    const input = BASE();
    const r = ok(applyBlockEdit(input, editInsight("i", "New")));
    const out = r.document as Obj;
    expect(out).not.toBe(input);
    expect(out.root).not.toBe(input.root);
    expect(find(out, "i")).not.toBe(find(input, "i"));
    expect(find(out, "m")).toBe(find(input, "m"));
    expect(find(out, "c")).toBe(find(input, "c"));
    expect(out.meta).toBe(input.meta);
  });

  test("keeps x-* and unknown keys at every level", () => {
    const r = ok(applyBlockEdit(BASE(), editInsight("i", "New")));
    expect((r.document as Obj)["x-saved-by"]).toBe("app");
    expect(find(r.document, "i")?.["x-owner"]).toBe("team-a");
    expect(propsOf(r.document, "i")["x-note"]).toBe(1);
  });

  test("keeps refs and other props the edit does not touch", () => {
    const input = doc([
      insight({}, { refs: [{ blockId: "m", label: "Chart" }], unknownProp: true }),
      { id: "m", type: "markdown", props: { content: "x" } },
    ]);
    const r = ok(applyBlockEdit(input, editInsight("i", "New")));
    expect(propsOf(r.document, "i").refs).toEqual([{ blockId: "m", label: "Chart" }]);
    expect(propsOf(r.document, "i").unknownProp).toBe(true);
  });

  test("a second edit keeps the first original", () => {
    const first = ok(applyBlockEdit(BASE(), editInsight("i", "First")));
    const second = ok(applyBlockEdit(first.document, editInsight("i", "Second", ["x"])));
    const props = propsOf(second.document, "i");
    expect(props.summary).toBe("Second");
    expect(props.reviewStatus).toBe("edited");
    expect(props.original).toEqual({
      summary: "Sales **rose**.",
      highlights: [{ text: "Up 5%" }],
      concerns: null,
    });
  });

  test("the original keeps the format it had (text stays text)", () => {
    const input = doc([insight({}, { format: "text" })]);
    const r = ok(applyBlockEdit(input, editInsight("i", "New")));
    expect((propsOf(r.document, "i").original as Obj).format).toBe("text");
    expect(propsOf(r.document, "i").format).toBe("markdown");
  });

  test("an edit saved as the same text is changed:false and returns the same document", () => {
    const input = BASE();
    const r = ok(applyBlockEdit(input, editInsight("i", "Sales **rose**.", ["Up 5%"], [])));
    expect(r.changed).toBe(false);
    expect(r.document).toBe(input);
    expect(r.warnings).toEqual([]);
  });

  test("an empty list equals a null or missing list", () => {
    const input = doc([insight({}, { highlights: undefined })]);
    const r = ok(applyBlockEdit(input, editInsight("i", "Sales **rose**.", [], [])));
    expect(r.changed).toBe(false);
  });

  test("blank lines are dropped from highlights and concerns", () => {
    const r = ok(applyBlockEdit(BASE(), editInsight("i", "S", ["a", "", "  ", "b"], ["", "c"])));
    expect(propsOf(r.document, "i").highlights).toEqual([{ text: "a" }, { text: "b" }]);
    expect(propsOf(r.document, "i").concerns).toEqual([{ text: "c" }]);
  });

  test("emptied lists become null", () => {
    const r = ok(applyBlockEdit(BASE(), editInsight("i", "S", [], [])));
    expect(propsOf(r.document, "i").highlights).toBeNull();
    expect(propsOf(r.document, "i").concerns).toBeNull();
  });

  test("an edit of an already edited block without an original does not make an original", () => {
    const input = doc([insight({}, { reviewStatus: "edited" })]);
    const r = ok(applyBlockEdit(input, editInsight("i", "New")));
    expect(r.warnings).toEqual([]);
    expect("original" in propsOf(r.document, "i")).toBe(false);
  });

  test("a reviewed block is edited: the original is kept", () => {
    const input = doc([insight({}, { reviewStatus: "reviewed" })]);
    const r = ok(applyBlockEdit(input, editInsight("i", "New")));
    expect(propsOf(r.document, "i").reviewStatus).toBe("edited");
    expect((propsOf(r.document, "i").original as Obj).summary).toBe("Sales **rose**.");
  });

  test("a __proto__ key in the document survives as an own key", () => {
    const text = '{"id":"i","type":"insight","props":{"summary":"s","__proto__":{"a":1}}}';
    const input = doc([JSON.parse(text) as Obj]);
    const r = ok(applyBlockEdit(input, editInsight("i", "New")));
    const props = propsOf(r.document, "i");
    expect(Object.keys(props)).toContain("__proto__");
    expect(Object.getPrototypeOf(props)).toBe(Object.prototype);
  });
});

describe("applyBlockEdit: edit a callout", () => {
  test("saves the body as markdown with the original", () => {
    const r = ok(
      applyBlockEdit(BASE(), { op: "edit", blockId: "c", callout: { body: "New body" } }),
    );
    expect(propsOf(r.document, "c")).toEqual({
      tone: "warning",
      body: "New body",
      format: "markdown",
      reviewStatus: "edited",
      original: { body: "Check the data." },
    });
  });

  test("the same body is changed:false", () => {
    const input = BASE();
    const r = ok(
      applyBlockEdit(input, { op: "edit", blockId: "c", callout: { body: "Check the data." } }),
    );
    expect(r.changed).toBe(false);
    expect(r.document).toBe(input);
  });

  test("a callout edit sent to an insight, and the other way, is edit_invalid", () => {
    expect(applyBlockEdit(BASE(), { op: "edit", blockId: "i", callout: { body: "x" } })).toEqual({
      ok: false,
      reason: "edit_invalid",
    });
    expect(applyBlockEdit(BASE(), editInsight("c", "x"))).toEqual({
      ok: false,
      reason: "edit_invalid",
    });
  });
});

describe("applyBlockEdit: limits", () => {
  const reason = (r: ReturnType<typeof applyBlockEdit>) => (r.ok ? "ok" : r.reason);
  const insightEdit = (summary: string, highlights: string[] = [], concerns: string[] = []) =>
    reason(applyBlockEdit(BASE(), editInsight("i", summary, highlights, concerns)));
  const calloutEdit = (body: string) =>
    reason(applyBlockEdit(BASE(), { op: "edit", blockId: "c", callout: { body } }));

  test("summary: 1 to 20,000 characters", () => {
    expect(insightEdit("")).toBe("edit_invalid");
    expect(insightEdit("a")).toBe("ok");
    expect(insightEdit("a".repeat(20_000))).toBe("ok");
    expect(insightEdit("a".repeat(20_001))).toBe("edit_invalid");
  });

  test("characters are counted as code points, not UTF-16 units", () => {
    expect(insightEdit("😀".repeat(20_000))).toBe("ok");
    expect(insightEdit("😀".repeat(20_001))).toBe("edit_invalid");
  });

  test("callout body: 1 to 10,000 characters", () => {
    expect(calloutEdit("")).toBe("edit_invalid");
    expect(calloutEdit("a".repeat(10_000))).toBe("ok");
    expect(calloutEdit("a".repeat(10_001))).toBe("edit_invalid");
  });

  test("items: up to 20 each, 1 to 2,000 characters", () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `h${i}`);
    expect(insightEdit("s", twenty, twenty)).toBe("ok");
    expect(insightEdit("s", [...twenty, "h20"])).toBe("edit_invalid");
    expect(insightEdit("s", [], [...twenty, "c20"])).toBe("edit_invalid");
    expect(insightEdit("s", ["a".repeat(2_000)])).toBe("ok");
    expect(insightEdit("s", ["a".repeat(2_001)])).toBe("edit_invalid");
  });

  test("blank lines do not count against the 20 items", () => {
    const lines = Array.from({ length: 20 }, (_, i) => `h${i}`).flatMap((x) => [x, ""]);
    expect(insightEdit("s", lines)).toBe("ok");
  });

  test("a malformed edit is edit_invalid and never throws", () => {
    const bad = (edit: unknown) => reason(applyBlockEdit(BASE(), edit as BlockEdit));
    expect(
      bad({ op: "edit", blockId: "i", insight: { summary: 1, highlights: [], concerns: [] } }),
    ).toBe("edit_invalid");
    expect(
      bad({ op: "edit", blockId: "i", insight: { summary: "s", highlights: "x", concerns: [] } }),
    ).toBe("edit_invalid");
    expect(bad({ op: "edit", blockId: "i" })).toBe("edit_invalid");
    expect(bad({ op: "nope", blockId: "i" })).toBe("edit_invalid");
    expect(bad(null)).toBe("edit_invalid");
  });

  test("the original is dropped with a warning when it is over 20,000 characters in total", () => {
    const big = doc([
      insight({}, { summary: "a".repeat(15_000), highlights: [{ text: "b".repeat(5_001) }] }),
    ]);
    const r = ok(applyBlockEdit(big, editInsight("i", "short")));
    expect(r.warnings).toEqual(["original_not_kept"]);
    expect(r.changed).toBe(true);
    const props = propsOf(r.document, "i");
    expect("original" in props).toBe(false);
    expect(props.summary).toBe("short");
    expect(props.reviewStatus).toBe("edited");
  });

  test("an original of exactly 20,000 characters is kept", () => {
    const edge = doc([
      insight({}, { summary: "a".repeat(15_000), highlights: [{ text: "b".repeat(5_000) }] }),
    ]);
    const r = ok(applyBlockEdit(edge, editInsight("i", "short")));
    expect(r.warnings).toEqual([]);
    expect("original" in propsOf(r.document, "i")).toBe(true);
  });

  test("a callout original over 20,000 characters is not kept either", () => {
    const big = doc([callout({ body: "a".repeat(20_001) })]);
    const r = ok(applyBlockEdit(big, { op: "edit", blockId: "c", callout: { body: "short" } }));
    expect(r.warnings).toEqual(["original_not_kept"]);
    expect("original" in propsOf(r.document, "c")).toBe(false);
  });
});

describe("applyBlockEdit: markReviewed", () => {
  test("a block with no status, or ai, becomes reviewed", () => {
    const none = ok(applyBlockEdit(BASE(), { op: "markReviewed", blockId: "i" }));
    expect(none.changed).toBe(true);
    expect(propsOf(none.document, "i").reviewStatus).toBe("reviewed");
    expect(propsOf(none.document, "i").summary).toBe("Sales **rose**.");
    const ai = ok(
      applyBlockEdit(doc([insight({}, { reviewStatus: "ai" })]), {
        op: "markReviewed",
        blockId: "i",
      }),
    );
    expect(propsOf(ai.document, "i").reviewStatus).toBe("reviewed");
  });

  test("works on a callout", () => {
    const r = ok(applyBlockEdit(BASE(), { op: "markReviewed", blockId: "c" }));
    expect(propsOf(r.document, "c").reviewStatus).toBe("reviewed");
  });

  test("an edited block stays edited: changed:false, same document", () => {
    const input = doc([insight({}, { reviewStatus: "edited" })]);
    const r = ok(applyBlockEdit(input, { op: "markReviewed", blockId: "i" }));
    expect(r.changed).toBe(false);
    expect(r.document).toBe(input);
  });

  test("a reviewed block is changed:false", () => {
    const input = doc([insight({}, { reviewStatus: "reviewed" })]);
    const r = ok(applyBlockEdit(input, { op: "markReviewed", blockId: "i" }));
    expect(r.changed).toBe(false);
    expect(r.document).toBe(input);
  });
});

describe("applyBlockEdit: restoreOriginal", () => {
  test("restores the text and format, removes the original, sets the status to ai", () => {
    const edited = ok(applyBlockEdit(BASE(), editInsight("i", "Changed", ["x"], ["y"])));
    const r = ok(applyBlockEdit(edited.document, { op: "restoreOriginal", blockId: "i" }));
    expect(r.changed).toBe(true);
    expect(propsOf(r.document, "i")).toEqual({
      summary: "Sales **rose**.",
      highlights: [{ text: "Up 5%" }],
      concerns: null,
      reviewStatus: "ai",
      "x-note": 1,
    });
  });

  test("restores a text format, and a callout", () => {
    const withText = doc([insight({}, { format: "text" }), callout()]);
    const edited = ok(applyBlockEdit(withText, editInsight("i", "Changed")));
    const back = ok(applyBlockEdit(edited.document, { op: "restoreOriginal", blockId: "i" }));
    expect(propsOf(back.document, "i").format).toBe("text");
    const c = ok(applyBlockEdit(withText, { op: "edit", blockId: "c", callout: { body: "N" } }));
    const cBack = ok(applyBlockEdit(c.document, { op: "restoreOriginal", blockId: "c" }));
    expect(propsOf(cBack.document, "c")).toEqual({
      tone: "warning",
      body: "Check the data.",
      reviewStatus: "ai",
    });
  });

  test("a block without an original is no_original", () => {
    expect(applyBlockEdit(BASE(), { op: "restoreOriginal", blockId: "i" })).toEqual({
      ok: false,
      reason: "no_original",
    });
  });

  test("an original that would not be valid text is edit_invalid, and nothing changes", () => {
    const input = doc([insight({}, { original: { summary: 5 } })]);
    expect(applyBlockEdit(input, { op: "restoreOriginal", blockId: "i" })).toEqual({
      ok: false,
      reason: "edit_invalid",
    });
  });
});

describe("applyBlockEdit: errors", () => {
  test("document_invalid: not an object, no root, root not an object", () => {
    const edit: BlockEdit = { op: "markReviewed", blockId: "i" };
    for (const document of [
      null,
      undefined,
      "x",
      5,
      [],
      {},
      { root: null },
      { root: [] },
      { root: "r" },
    ]) {
      expect(applyBlockEdit(document, edit)).toEqual({ ok: false, reason: "document_invalid" });
    }
  });

  test("block_not_found", () => {
    expect(applyBlockEdit(BASE(), { op: "markReviewed", blockId: "nope" })).toEqual({
      ok: false,
      reason: "block_not_found",
    });
  });

  test("block_not_editable: only insight and callout", () => {
    for (const blockId of ["m", "root"]) {
      expect(applyBlockEdit(BASE(), { op: "markReviewed", blockId })).toEqual({
        ok: false,
        reason: "block_not_editable",
      });
    }
    expect(applyBlockEdit(BASE(), editInsight("m", "x"))).toEqual({
      ok: false,
      reason: "block_not_editable",
    });
  });

  test("an unknown block type is not editable", () => {
    const input = doc([{ id: "f", type: "future-block", props: {} }]);
    expect(applyBlockEdit(input, { op: "markReviewed", blockId: "f" })).toEqual({
      ok: false,
      reason: "block_not_editable",
    });
  });

  test("a block with malformed props is edit_invalid, and never throws", () => {
    const input = doc([{ id: "i", type: "insight", props: "oops" }]);
    expect(applyBlockEdit(input, editInsight("i", "x"))).toEqual({
      ok: false,
      reason: "edit_invalid",
    });
  });
});

describe("applyBlockEdit: finding the block", () => {
  test("finds a block in a section, a stack, and a switch candidate", () => {
    const input = doc([
      {
        id: "sec",
        type: "section",
        title: "S",
        children: [
          {
            id: "stk",
            type: "stack",
            children: [
              {
                id: "sw",
                type: "switch",
                props: { control: "tabs" },
                children: [
                  { id: "a", type: "callout", title: "A", props: { body: "in switch" } },
                  { id: "b", type: "insight", title: "B", props: { summary: "in switch too" } },
                ],
              },
            ],
          },
        ],
      },
    ]);
    const a = ok(applyBlockEdit(input, { op: "edit", blockId: "a", callout: { body: "A2" } }));
    expect(propsOf(a.document, "a").body).toBe("A2");
    const b = ok(applyBlockEdit(input, editInsight("b", "B2")));
    expect(propsOf(b.document, "b").summary).toBe("B2");
    expect(propsOf(b.document, "a").body).toBe("in switch");
    // Ancestors are copied, siblings are shared.
    expect(find(b.document, "a")).toBe(find(input, "a"));
    expect(find(b.document, "sec")).not.toBe(find(input, "sec"));
  });

  test("a duplicated id is the first one in document order", () => {
    const input = doc([
      {
        id: "g",
        type: "stack",
        children: [callout({ body: "first" }), callout({ body: "inner" })],
      },
      callout({ body: "second" }),
    ]);
    const r = ok(applyBlockEdit(input, { op: "markReviewed", blockId: "c" }));
    const kids = ((r.document as Obj).root as Obj).children as Obj[];
    expect((((kids[0] as Obj).children as Obj[])[0] as Obj).props).toMatchObject({
      reviewStatus: "reviewed",
    });
    expect(kids[1]).toBe(((input.root as Obj).children as Obj[])[1]);
  });

  test("a block deeper than the nesting limit is not found, and the walk does not overflow", () => {
    let node: Obj = callout();
    for (let i = 0; i < 40; i++) node = { id: `n${i}`, type: "stack", children: [node] };
    const input = doc([node]);
    expect(applyBlockEdit(input, { op: "markReviewed", blockId: "c" })).toEqual({
      ok: false,
      reason: "block_not_found",
    });
  });

  test("a child that is not an object is skipped", () => {
    const input = doc([null as never, "x" as never, callout()]);
    expect(ok(applyBlockEdit(input, { op: "markReviewed", blockId: "c" })).changed).toBe(true);
  });
});

describe("applyBlockEdit: the result reads back", () => {
  test("an edited document still parses, with the edit in place and no diagnostics", () => {
    const input = doc([
      { id: "m", type: "markdown", props: { content: "x" } },
      insight({}, { refs: [{ blockId: "m" }] }),
    ]);
    const r = ok(applyBlockEdit(input, editInsight("i", "New", ["a"])));
    const parsed = safeParseDocument(r.document);
    expect(parsed.success).toBe(true);
    // The unknown key "x-note" of the fixture is the only thing the reader mentions.
    expect(parsed.diagnostics.filter((d) => d.code !== "unknown_key")).toEqual([]);
  });
});

describe("public surface", () => {
  test("applyBlockEdit is exported from the root", () => {
    expect(typeof root.applyBlockEdit).toBe("function");
  });
});

describe("applyBlockEdit: only what the parser draws", () => {
  for (const type of ["divider", "not_a_type"])
    test(`a block under "children" of a ${type} is not found`, () => {
      const hidden = { id: type, type, children: [callout({ body: "hidden" })] };
      const input = doc([hidden, callout()]);
      const r = applyBlockEdit(input, { blockId: "c", op: "edit", callout: { body: "fixed" } });
      if (!r.ok) throw new Error(r.reason);
      const [first, second] = (r.document as { root: { children: Obj[] } }).root.children;
      expect(first).toEqual(hidden);
      expect((second as Obj & { props: Obj }).props.body).toBe("fixed");
    });
});
