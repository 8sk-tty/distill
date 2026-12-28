// Card view of the table block (`mobile: "cards"`, narrow tier on screen). Effects do not run in
// `renderToString`, so the settle status is read from what the table hands to `TableRoot`.
import { describe, expect, spyOn, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { CARD_GAP_PX } from "../src/blocks/table/constants.ts";
import { Table, TableCardViewSlot } from "../src/blocks/table/index.tsx";
import * as settle from "../src/blocks/table/settle.tsx";
import * as filtered from "../src/data/filtered.ts";
import { createFormatters, messages as allMessages } from "../src/i18n/index.ts";
import { DOM_ROW_MARGIN, ROW_HEIGHT_PX } from "../src/internal/constants.ts";
import type { BlockEnvironment, RenderContextValue } from "../src/internal/contracts.ts";
import { RenderContext } from "../src/renderer/context.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import type {
  BlockComponentProps,
  Column,
  DatasetState,
  InlineDatasetState,
  RefDatasetState,
  RowState,
  SettleStatus,
  SortSpec,
  Tier,
} from "../src/types.ts";
import * as ui from "../src/ui/index.tsx";

type Props = NonNullable<Parameters<typeof Table>[0]["block"]["props"]>;

const columns: Column[] = [
  { key: "id", label: "ID", type: "string" },
  { key: "amount", label: "Amount", type: "number" },
  { key: "note", type: "string" },
];
const format = createFormatters({ locale: "en-US", meta: {} as never });
const messages = allMessages.en;

interface Options {
  tier?: Tier;
  target?: "screen" | "print";
  props?: Props | undefined;
  scrollElement?: HTMLElement | null;
  /** Inside a renderer, where the table can ask whether its dataset is filtered. */
  inRenderer?: boolean;
  /** Mounts the card view itself, without `Table` choosing the view. */
  cardView?: boolean;
}

/** Renders a narrow `mobile: "cards"` table and records what it gave to `TableRoot`. */
function render(data: DatasetState | undefined, options: Options = {}) {
  const env: BlockEnvironment = {
    width: { kind: "grid", span: 12 },
    scrollElement: options.scrollElement,
    messages,
    ...ENV_V03_DEFAULTS,
  };
  const props: BlockComponentProps<Props | undefined> = {
    block: {
      id: "t",
      type: "table",
      title: "Orders",
      dataset: "ds",
      props: "props" in options ? options.props : { mobile: "cards" },
    },
    data,
    mode: "dashboard",
    target: options.target ?? "screen",
    tier: options.tier ?? "narrow",
    format,
    reportSettled: () => {},
  };
  const table = (
    <BlockEnvironmentContext.Provider value={env}>
      {options.cardView ? (
        <TableCardViewSlot
          {...props}
          data={data}
          tableView="cards"
          messages={messages}
          columns={data?.columns ?? []}
          scrollElement={options.scrollElement}
          width={env.width}
        />
      ) : (
        <Table {...props} />
      )}
    </BlockEnvironmentContext.Provider>
  );
  const context = {
    document: { datasets: {}, filters: [] },
    state: {},
  } as unknown as RenderContextValue;
  const root = spyOn(settle, "TableRoot");
  try {
    const html = renderToString(
      options.inRenderer ? (
        <RenderContext.Provider value={context}>{table}</RenderContext.Provider>
      ) : (
        table
      ),
    );
    const calls = root.mock.calls.map((call) => call[0]);
    return {
      html,
      next: calls.at(-1)?.next as SettleStatus | undefined,
      resetKey: calls.at(-1)?.resetKey,
      roots: calls.length,
    };
  } finally {
    root.mockRestore();
  }
}

const count = (html: string, re: RegExp) => (html.match(re) ?? []).length;
const cardCount = (html: string) => count(html, /data-distill-card=""/g);
const cardsOf = (html: string) =>
  [...html.matchAll(/<li [^>]*data-distill-card=""[\s\S]*?<\/li>/g)].map((m) => m[0]);
const textOf = (html: string) =>
  html
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, "|")
    .split("|")
    .filter(Boolean);
const heightsOf = (html: string) =>
  cardsOf(html).map((card) => Number(/^<li [^>]*style="[^"]*?height:(\d+)px/.exec(card)?.[1]));

const makeRows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `r${i}`, amount: 1234 + i, note: null }));

function inline(n: number, over: Partial<InlineDatasetState> = {}): InlineDatasetState {
  return {
    kind: "inline",
    status: n ? "ready" : "empty",
    columns,
    rows: makeRows(n),
    total: n,
    sort: [],
    setSort() {},
    ...over,
  };
}

function ref(
  over: Partial<RefDatasetState> = {},
  getRow: (i: number) => RowState = (i) => ({
    state: "loaded",
    row: { id: `r${i}`, amount: i, note: null },
  }),
): RefDatasetState {
  return {
    kind: "ref",
    status: "ready",
    columns,
    total: 50_000,
    sort: [],
    setSort() {},
    getRow,
    ensureRange() {},
    retry() {},
    ...over,
  };
}

describe("when the table draws cards", () => {
  test('narrow + screen + mobile: "cards": cards instead of a table', () => {
    for (const data of [inline(3), ref({ total: 3 })]) {
      const { html } = render(data);
      expect(cardCount(html), data.kind).toBe(3);
      expect(html, data.kind).not.toContain("<table");
    }
  });

  test("every other combination keeps the rows", () => {
    const cases: [string, Options][] = [
      ["medium", { tier: "medium" }],
      ["wide", { tier: "wide" }],
      ["print target", { target: "print" }],
      ['mobile: "scroll"', { props: { mobile: "scroll" } }],
      ["no mobile", { props: {} }],
      ["no props", { props: undefined }],
    ];
    for (const [name, options] of cases) {
      const { html } = render(inline(3), options);
      expect(html, name).toContain("<table");
      expect(cardCount(html), name).toBe(0);
    }
  });

  test("print data keeps the print table", () => {
    const { html } = render({
      kind: "print",
      status: "ready",
      columns,
      rows: makeRows(3),
      total: 3,
      omitted: 0,
      complete: true,
    });
    expect(html).toContain("<table");
    expect(cardCount(html)).toBe(0);
  });

  test("no data: the error message of the row view, settled as an error", () => {
    const { html, next, resetKey, roots } = render(undefined);
    expect(html).toContain(messages.error);
    expect(cardCount(html)).toBe(0);
    expect(html).not.toContain("<select");
    expect({ next, resetKey, roots }).toEqual({ next: "error", resetKey: "no-data", roots: 1 });
  });

  test("a card list too tall to scroll keeps the rows", () => {
    // 3 columns make a card slot of 134px: 59 701 cards stay under 8 000 000px, 59 702 do not.
    const under = render(ref({ total: 59_701 }));
    expect(cardCount(under.html)).toBeGreaterThan(0);
    expect(under.html).not.toContain("<table");
    const over = render(ref({ total: 59_702 }));
    expect(over.html).toContain("<table");
    expect(cardCount(over.html)).toBe(0);
    expect(over.resetKey).toContain('"rows"');
  });

  test("the height counts the displayed columns, not every column of the data", () => {
    const one: Props = { mobile: "cards", columns: ["id"] };
    expect(cardCount(render(ref({ total: 100_000 }), { props: one }).html)).toBeGreaterThan(0);
    expect(cardCount(render(ref({ total: 100_000 })).html)).toBe(0);
  });

  test("the settle latch is keyed by the card view", () => {
    expect(render(inline(3)).resetKey).toContain('"cards"');
  });
});

describe("a card", () => {
  const props: Props = { mobile: "cards", columns: ["note", "amount", "id"] };

  test("one card per row, in a list", () => {
    const { html } = render(inline(3));
    expect(html).toMatch(/<ul [^>]*>\s*<li /);
    expect(cardsOf(html)).toHaveLength(3);
  });

  test("the first displayed column is the title; the others are label / value pairs, formatted like cells", () => {
    const { html } = render(inline(1), {
      props: { mobile: "cards", columns: ["id", "amount", "note"] },
    });
    const card = cardsOf(html)[0] ?? "";
    // title (no label), then label/value; a null cell goes through format.cell
    expect(textOf(card)).toEqual(["r0", "Amount", "1,234", "note", "—"]);
    expect(count(card, /<dt[ >]/g)).toBe(2);
    expect(count(card, /<dd[ >]/g)).toBe(2);
  });

  test("columns follow props.columns", () => {
    const card = cardsOf(render(inline(1), { props }).html)[0] ?? "";
    expect(textOf(card)).toEqual(["—", "Amount", "1,234", "ID", "r0"]);
  });

  test("the height is fixed by the number of columns, whatever the values are", () => {
    const long = inline(2, {
      rows: [
        { id: "x".repeat(500), amount: 1, note: "word ".repeat(200) },
        { id: "a", amount: 2, note: null },
      ],
    });
    const three = heightsOf(render(long).html);
    const two = heightsOf(
      render(long, { props: { mobile: "cards", columns: ["id", "note"] } }).html,
    );
    expect(three).toHaveLength(2);
    expect(three[0]).toBe(three[1] as number);
    expect((three[0] as number) - (two[0] as number)).toBe(ROW_HEIGHT_PX);
    expect(three[0] as number).toBeGreaterThan(3 * ROW_HEIGHT_PX); // rows plus padding
  });

  test("long text is truncated, never wrapped; the full text stays in title", () => {
    const value = "word ".repeat(100).trim();
    const card =
      cardsOf(render(inline(1, { rows: [{ id: value, amount: 1, note: value }] })).html)[0] ?? "";
    expect(card).toContain("ds:overflow-hidden");
    expect(count(card, new RegExp(`class="[^"]*ds:truncate[^"]*" title="${value}"`, "g"))).toBe(2);
  });

  test("frozenColumns has no effect", () => {
    const plain = render(inline(2)).html;
    const { html } = render(inline(2), { props: { mobile: "cards", frozenColumns: 2 } });
    expect(html).toBe(plain);
  });

  test("the gap sits between cards: none under the last one, unless the list is virtual", () => {
    const gaps = (data: DatasetState) =>
      cardsOf(render(data).html).map((card) => /^<li [^>]*margin-bottom:8px/.test(card));
    expect(gaps(inline(3))).toEqual([true, true, false]);
    // a virtual card fills a whole slot (card plus gap), also the last one of the data
    expect(gaps(ref({ total: 3 }))).toEqual([true, true, true]);
  });

  test("no view toggle: loaded cards come with no button at all", () => {
    expect(render(inline(3)).html).not.toContain("<button");
  });
});

describe("conditional formats on a card (m3.md 3.11: the same look as the row view)", () => {
  const cardProps = (conditionalFormats: Props["conditionalFormats"]): Props => ({
    mobile: "cards",
    columns: ["id", "amount", "note"],
    conditionalFormats,
  });
  const toneOf = (html: string) =>
    [...html.matchAll(/data-distill-tone="(\w+)"/g)].map((m) => m[1]);

  test("a tone rule tones the line of the matching card only; the text stays", () => {
    const { html } = render(inline(3), {
      props: cardProps([{ column: "amount", when: { op: "gt", value: 1235 }, tone: "negative" }]),
    });
    const [first, second, third] = cardsOf(html);
    expect(toneOf(first ?? "")).toEqual([]);
    expect(toneOf(second ?? "")).toEqual([]);
    expect(toneOf(third ?? "")).toEqual(["negative"]);
    // the tone lands on the amount's own line, as the cell's does in the row view
    const line = /<div [^>]*data-distill-tone="negative"[\s\S]*?<\/div>/.exec(third ?? "")?.[0];
    expect(line).toContain("ds:bg-(--ds-tone-danger-bg)!");
    expect(line).toContain("ds:text-(--ds-tone-danger-fg)!");
    expect(textOf(line ?? "")).toEqual(["Amount", "1,236"]);
  });

  test("the title is the first column: a rule on it tones the title", () => {
    const { html } = render(inline(2), {
      props: cardProps([{ column: "id", when: { op: "eq", value: "r1" }, tone: "warning" }]),
    });
    const cards = cardsOf(html);
    expect(toneOf(cards[0] ?? "")).toEqual([]);
    expect(toneOf(cards[1] ?? "")).toEqual(["warning"]);
    expect(/<div [^>]*data-distill-tone="warning"[^>]*>r1</.test(cards[1] ?? "")).toBe(true);
  });

  test("a row rule tones every line of its card, the title included", () => {
    const { html } = render(inline(2), {
      props: cardProps([
        { column: "id", when: { op: "eq", value: "r0" }, tone: "emphasis", target: "row" },
      ]),
    });
    const cards = cardsOf(html);
    expect(toneOf(cards[0] ?? "")).toEqual(["emphasis", "emphasis", "emphasis"]);
    expect(toneOf(cards[1] ?? "")).toEqual([]);
  });

  test("a bar rule draws the bar behind the value, as long as the row view's", () => {
    const { html } = render(inline(2), {
      props: cardProps([
        { column: "amount", style: "bar", max: 2000, when: { op: "gt", value: 0 } },
      ]),
    });
    const cards = cardsOf(html);
    // 1234 / 2000 = 61.7 %, 1235 / 2000 = 61.75 %
    expect(cards[0]).toContain('data-distill-bar=""');
    expect(cards[0]).toContain("inline-size:61.7%");
    expect(cards[1]).toContain("inline-size:61.75%");
    expect(count(cards[0] ?? "", /data-distill-bar/g)).toBe(1);
    expect(toneOf(cards[0] ?? "")).toEqual([]);
    expect(textOf(cards[0] ?? "")).toEqual(["r0", "Amount", "1,234", "note", "—"]);
  });

  test("no rules: no tone and no bar at all", () => {
    const { html } = render(inline(2), { props: cardProps(undefined) });
    expect(html).not.toContain("data-distill-tone");
    expect(html).not.toContain("data-distill-bar");
  });

  test("the total card has no look of its own: a rule never reaches it", () => {
    const { html } = render(inline(2), {
      props: {
        ...cardProps([{ column: "amount", when: { op: "gt", value: 0 }, tone: "negative" }]),
        totalRow: { label: "Sum", values: { amount: 2469 } },
      },
    });
    const total = /data-distill-total-card=""[\s\S]*$/.exec(html)?.[0] ?? "";
    expect(total).toContain("Sum");
    expect(total).not.toContain("data-distill-tone");
  });
});

describe("the total card", () => {
  // `id` is the first column: its place holds the label, whatever `values` says for it.
  const totalRow = { label: "Grand total", values: { id: "ignored", amount: 999_999 } };
  const props: Props = { mobile: "cards", totalRow };
  /** The total card and the closing tags after it, or "" without one. */
  const totalOf = (html: string) => {
    const start = html.indexOf("<div data-distill-total-card");
    return start < 0 ? "" : html.slice(start);
  };

  test("its label looks like a title; values are formatted like cells; columns without one are left out", () => {
    const total = totalOf(render(inline(2), { props }).html);
    expect(total).toMatch(
      /<div class="ds:m-0 ds:truncate ds:text-sm ds:font-semibold" title="Grand total"[^>]*>Grand total<\/div>/,
    );
    expect(textOf(total)).toEqual(["Grand total", "Amount", "999,999"]);
  });

  // The level would depend on the headings around the table.
  test("its label is not a heading", () => {
    expect(totalOf(render(inline(2), { props }).html)).not.toMatch(/<h[1-6]/);
  });

  /** The start tag of the element the total card is in. */
  const parentOfTotal = (html: string) => {
    const open: string[] = [];
    for (const [tag, closing] of html.matchAll(/<(\/?)[a-z][^>]*>/g)) {
      if (tag.startsWith("<div data-distill-total-card")) break;
      if (closing) open.pop();
      else if (!tag.endsWith("/>")) open.push(tag);
    }
    return open.at(-1);
  };

  // The gap of a virtual list's last slot is seen only when the host scrolls: a list with a scroller
  // of its own keeps it inside that box, where it is not seen until the end is reached.
  test.each([
    ["a short list", 5, undefined, CARD_GAP_PX],
    ["a virtual list with its own scroller", 201, undefined, CARD_GAP_PX],
    // here the list's own end is the gap
    ["a virtual list the host scrolls", 201, {} as HTMLElement, 0],
  ])("the space above it under %s", (_, rows, scrollElement, space) => {
    const { html } = render(inline(rows), {
      props,
      ...(scrollElement ? { scrollElement } : {}),
    });
    const above = /<div data-distill-total-card="" [^>]*style="[^"]*margin-top:(\d+)/.exec(html);
    expect(Number(above?.[1])).toBe(space);
    // Nothing else between them: the list and the card share a wrapper without a flex gap.
    expect(parentOfTotal(html)).toBe("<div>");
  });

  test("without a label of its own, the default one", () => {
    const { html } = render(inline(2), {
      props: { mobile: "cards", totalRow: { values: { amount: 1 } } },
    });
    expect(textOf(totalOf(html))).toEqual([messages.totalRow, "Amount", "1"]);
  });

  test("one card after the list, not one of its items", () => {
    const { html } = render(inline(2), { props });
    expect(cardCount(html)).toBe(2);
    expect(count(html, /data-distill-total-card=""/g)).toBe(1);
    expect(html).toContain("</ul><div data-distill-total-card");
  });

  test.each([
    ["inline", inline(201)],
    ["ref", ref()],
  ])("a virtual list (%s): after the scroller, so it never scrolls away", (_, data) => {
    const { html } = render(data, { props });
    expect(html).toContain("</ul></div><div data-distill-total-card");
    expect(count(html, /data-distill-total-card=""/g)).toBe(1);
  });

  test("a host scrollElement: after the list", () => {
    const { html } = render(ref(), { props, scrollElement: {} as HTMLElement });
    expect(html).toContain("</ul><div data-distill-total-card");
  });

  test("none without totalRow", () => {
    expect(totalOf(render(inline(2)).html)).toBe("");
  });

  test("shown inside a renderer, hidden while a filter changes the rows", () => {
    expect(totalOf(render(inline(2), { props, inRenderer: true }).html)).not.toBe("");
    const spy = spyOn(filtered, "isDatasetFiltered").mockReturnValue(true);
    try {
      expect(totalOf(render(inline(2), { props, inRenderer: true }).html)).toBe("");
      expect(spy).toHaveBeenCalledWith("ds", expect.anything());
    } finally {
      spy.mockRestore();
    }
  });

  test.each([
    ["empty", inline(0)],
    ["loading", ref({ status: "loading", total: undefined })],
    ["error", ref({ status: "error", total: undefined })],
  ])("none while the table is %s, as in the row view", (_, data) => {
    const { html } = render(data, { props });
    expect(totalOf(html)).toBe("");
    expect(html).not.toContain("Grand total");
  });
});

describe("sort select", () => {
  const optionsOf = (html: string) =>
    [...html.matchAll(/<option ([^>]*)>([\s\S]*?)<\/option>/g)].map((m) => ({
      label: textOf(m[2] ?? "").join(""),
      selected: (m[1] ?? "").includes("selected"),
    }));
  const selected = (sort: SortSpec[], options?: Options) =>
    optionsOf(render(inline(3, { sort }), options).html)
      .filter((o) => o.selected)
      .map((o) => o.label);

  test("named, a 44px target, inside the card view", () => {
    const { html } = render(inline(3));
    expect(count(html, /<select /g)).toBe(1);
    expect(html).toMatch(/<select aria-label="Sort" class="[^"]*ds:min-h-\[44px\]/);
    expect(html.indexOf("<select")).toBeLessThan(html.indexOf("data-distill-card"));
  });

  test("default order, then ascending and descending for each displayed column", () => {
    const { html } = render(inline(3), { props: { mobile: "cards", columns: ["amount", "note"] } });
    expect(optionsOf(html).map((o) => o.label)).toEqual([
      "Default order",
      "Amount (ascending)",
      "Amount (descending)",
      "note (ascending)",
      "note (descending)",
    ]);
  });

  test("the selected option mirrors the first sort entry", () => {
    expect(selected([])).toEqual(["Default order"]);
    expect(selected([{ field: "amount", dir: "desc" }])).toEqual(["Amount (descending)"]);
    expect(
      selected([
        { field: "note", dir: "asc" },
        { field: "amount", dir: "desc" },
      ]),
    ).toEqual(["note (ascending)"]);
  });

  test("a sort on a column that is not displayed shows the default option", () => {
    expect(
      selected([{ field: "amount", dir: "asc" }], {
        props: { mobile: "cards", columns: ["id"] },
      }),
    ).toEqual(["Default order"]);
  });

  test("choosing an option calls setSort; default clears the sort", () => {
    const calls: SortSpec[][] = [];
    const select = spyOn(ui, "Select");
    try {
      render(inline(3, { setSort: (sort) => calls.push(sort) }));
      const given = select.mock.calls.at(-1)?.[0];
      if (!given) throw new Error("no <Select> was rendered");
      const { items, onChange } = given;
      const idOf = (label: string) => items.find((i) => i.label === label)?.id as string;
      onChange(idOf("Amount (descending)"));
      onChange(idOf("note (ascending)"));
      onChange(idOf("Default order"));
    } finally {
      select.mockRestore();
    }
    expect(calls).toEqual([
      [{ field: "amount", dir: "desc" }],
      [{ field: "note", dir: "asc" }],
      [],
    ]);
  });

  test("the block never sorts: rows stay in the order of the data", () => {
    const { html } = render(inline(3, { sort: [{ field: "amount", dir: "desc" }] }));
    expect(cardsOf(html).map((card) => textOf(card)[0])).toEqual(["r0", "r1", "r2"]);
  });
});

describe("virtual cards", () => {
  /** Height of the cards that are not rendered, as padding after the rendered ones. */
  const paddingBottom = (html: string) =>
    Number(/<ul [^>]*style="[^"]*padding-bottom:(\d+)px/.exec(html)?.[1] ?? 0);
  const maxHeight = (html: string) => Number(/max-height:(\d+)px/.exec(html)?.[1]);

  test("200 inline rows: every card, no inner scroller", () => {
    const { html } = render(inline(200));
    expect(cardCount(html)).toBe(200);
    expect(html).not.toContain("max-height");
    expect(html).not.toContain("aria-setsize");
  });

  for (const [name, data, total] of [
    ["201 inline rows", inline(201), 201],
    ["a 50 000-row ref dataset", ref(), 50_000],
    ["a 3-row ref dataset", ref({ total: 3 }), 3],
  ] as const) {
    test(`${name}: an inner scroller that renders a bounded window of equal slots`, () => {
      const { html } = render(data);
      expect(html).toMatch(
        /<div tabindex="0" role="region" aria-label="Orders" class="[^"]*ds:overflow-y-auto/,
      );
      const rendered = cardCount(html);
      const height = heightsOf(html)[0] as number;
      const visible = Math.ceil(maxHeight(html) / height);
      expect(rendered).toBeGreaterThan(0);
      expect(rendered).toBeLessThanOrEqual(Math.min(total, visible + DOM_ROW_MARGIN));
      expect(html).toContain(`aria-setsize="${total}"`);
      expect(html).toContain('aria-posinset="1"');
      // the rest of the list is padding: a whole number of slots (card plus gap) per missing card
      const rest = total - rendered;
      if (rest === 0) expect(paddingBottom(html)).toBe(0);
      else {
        expect(paddingBottom(html) % rest).toBe(0);
        expect(paddingBottom(html) / rest).toBeGreaterThanOrEqual(height);
      }
    });
  }

  test("a host scrollElement: no inner scroller", () => {
    for (const data of [inline(201), ref()]) {
      const { html } = render(data, { scrollElement: {} as HTMLElement });
      expect(html, data.kind).toContain("<ul ");
      expect(html, data.kind).not.toContain("max-height");
      expect(html, data.kind).not.toContain("ds:overflow-y-auto");
    }
  });

  test("a scrollElement that is not attached yet: placeholder, no cards, not settled", () => {
    for (const data of [inline(201), ref()]) {
      const { html, next, roots } = render(data, { scrollElement: null });
      expect(html, data.kind).toContain('aria-busy="true"');
      expect(cardCount(html), data.kind).toBe(0);
      expect({ next, roots }, data.kind).toEqual({ next: undefined, roots: 1 });
    }
  });

  test("a small inline table does not wait for the scrollElement", () => {
    const { html, next } = render(inline(3), { scrollElement: null });
    expect(cardCount(html)).toBe(3);
    expect(next).toBe("success");
  });
});

describe("states and settle status", () => {
  test("inline rows: settled as success", () => {
    expect(render(inline(3)).next).toBe("success");
  });

  test("empty (inline and ref): the empty message, settled as empty", () => {
    for (const data of [inline(0), ref({ status: "empty", total: 0 })]) {
      const { html, next } = render(data);
      expect(html, data.kind).toContain(messages.empty);
      expect(cardCount(html), data.kind).toBe(0);
      expect(next, data.kind).toBe("empty");
    }
  });

  test("a first load shows rows, not cards: the row count is not known yet", () => {
    const { html } = render(ref({ status: "loading", total: undefined }));
    expect(html).toContain('role="status"');
    expect(html).not.toContain("<select");
  });

  // Without a total, `Table` only draws cards while a new sort loads, so the view is mounted itself.
  test("ref loading: skeleton, not settled", () => {
    const { html, next, roots } = render(ref({ status: "loading", total: undefined }), {
      cardView: true,
    });
    expect(html).toContain('role="status"');
    expect(html).toContain(messages.loading);
    expect(cardCount(html)).toBe(0);
    expect({ next, roots }).toEqual({ next: undefined, roots: 1 });
  });

  test("ref error: message and retry, settled as an error", () => {
    const { html, next } = render(ref({ status: "error", total: undefined }), { cardView: true });
    expect(html).toContain(messages.error);
    expect(html).toMatch(new RegExp(`<button [^>]*>${messages.retry}</button>`));
    expect(next).toBe("error");
  });

  test("loaded ref rows: settled as success", () => {
    expect(render(ref({ total: 3 })).next).toBe("success");
  });

  test("pending rows: skeleton cards of the same height, not settled", () => {
    const pending = render(ref({ total: 3 }, () => ({ state: "pending" })));
    expect(cardCount(pending.html)).toBe(3);
    expect(count(pending.html, /<li [^>]*aria-busy="true"/g)).toBe(3);
    expect(pending.next).toBeUndefined();
    expect(heightsOf(pending.html)).toEqual(heightsOf(render(ref({ total: 3 })).html));
  });

  test("failed rows: a card of the same height with a 44px retry, settled as an error", () => {
    const failed = render(ref({ total: 3 }, () => ({ state: "failed", error: new Error("x") })));
    const cards = cardsOf(failed.html);
    expect(cards).toHaveLength(3);
    expect(cards[0]).toContain('data-distill-row-state="failed"');
    expect(cards[0]).toContain(messages.error);
    expect(cards[0]).toMatch(new RegExp(`<button [^>]*min-height:44px[^>]*>${messages.retry}<`));
    expect(failed.next).toBe("error");
    expect(heightsOf(failed.html)).toEqual(heightsOf(render(ref({ total: 3 })).html));
  });
});

describe("group subtotals in the card headings", () => {
  const rows = [
    { id: "r0", amount: 1000, note: "east" },
    { id: "r1", amount: 2000, note: "east" },
    { id: "r2", amount: 5, note: "west" },
  ];
  const grouped: Props = {
    mobile: "cards",
    groupBy: { field: "note", subtotals: [{ group: "east", values: { amount: 3000 } }] },
  };
  const data = () => inline(3, { rows });
  const headingsOf = (html: string) =>
    [...html.matchAll(/<li data-distill-group-heading=""[\s\S]*?<\/li>/g)].map((m) => m[0]);
  const heightOf = (heading: string) => Number(/height:(\d+)px/.exec(heading)?.[1]);

  test("a label / value line per subtotal the group has, formatted like the cells", () => {
    const [east, west] = headingsOf(render(data(), { props: grouped }).html);
    expect(textOf(east ?? "")).toEqual(["east", "Amount", "3,000"]);
    // a group without a subtotal is its line alone: no label with an empty value
    expect(textOf(west ?? "")).toEqual(["west"]);
    expect(west).not.toContain("<dl");
    expect([heightOf(east ?? ""), heightOf(west ?? "")]).toEqual([
      2 * ROW_HEIGHT_PX,
      ROW_HEIGHT_PX,
    ]);
  });

  test("a virtual list counts each heading at its own height", () => {
    const count = 400;
    const many = Array.from({ length: count }, (_, i) => ({
      id: `r${i}`,
      amount: i,
      note: `g${Math.floor(i / 2)}`,
    }));
    const heightWith = (withSubtotal: number) => {
      const subtotals = Array.from({ length: withSubtotal }, (_, i) => ({
        // from the end, so that these headings are in the padding below the drawn cards
        group: `g${count / 2 - 1 - i}`,
        values: { amount: 1 },
      }));
      const props: Props = { mobile: "cards", groupBy: { field: "note", subtotals } };
      const { html } = render(inline(count, { rows: many }), { props });
      return Number(/padding-bottom:(\d+)px/.exec(html)?.[1]);
    };
    expect(heightWith(3) - heightWith(1)).toBe(2 * ROW_HEIGHT_PX);
  });

  test("a subtotal of the first column shows after the group's name", () => {
    const props: Props = {
      mobile: "cards",
      groupBy: { field: "note", subtotals: [{ group: "east", values: { id: "2 items" } }] },
    };
    const [east] = headingsOf(render(data(), { props }).html);
    expect(textOf(east ?? "")).toEqual(["east 2 items"]);
    expect(heightOf(east ?? "")).toBe(ROW_HEIGHT_PX);
  });

  test("hidden while a filter changes the rows", () => {
    const spy = spyOn(filtered, "isDatasetFiltered").mockReturnValue(true);
    try {
      const [east] = headingsOf(render(data(), { props: grouped, inRenderer: true }).html);
      expect(textOf(east ?? "")).toEqual(["east"]);
      expect(heightOf(east ?? "")).toBe(ROW_HEIGHT_PX);
    } finally {
      spy.mockRestore();
    }
  });
});
