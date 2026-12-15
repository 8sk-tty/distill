import { describe, expect, test } from "bun:test";
import type { KpiItem } from "@8sk-tty/distill-schema";
import { Insight } from "../src/blocks/insight/index.tsx";
import { withRenderContext } from "./render-context-helper.tsx";
import { KpiGrid } from "../src/blocks/kpi-grid/index.tsx";
import {
  comparisonDirection,
  pickComparison,
  SENTIMENT_TEXT_CLASS,
  sentimentOf,
} from "../src/blocks/kpi-grid/logic.ts";
import { makeProps, render } from "./blocks-simple-helpers.tsx";

describe("sentiment → colour", () => {
  test("maps to the theme token classes, never to a sign", () => {
    expect(SENTIMENT_TEXT_CLASS).toEqual({
      positive: "ds:text-positive",
      negative: "ds:text-negative",
      neutral: "ds:text-fg",
    });
  });

  test("an omitted sentiment is neutral; the comparison falls back to the item", () => {
    expect(sentimentOf(undefined, undefined)).toBe("neutral");
    expect(sentimentOf(undefined, "negative")).toBe("negative");
    expect(sentimentOf("positive", "negative")).toBe("positive");
  });
});

describe("pickComparison (the comparison at an index; the first by default)", () => {
  const item = (over: Partial<KpiItem>): KpiItem => ({ label: "L", value: 1, ...over });

  test("no comparisons → undefined", () => {
    expect(pickComparison(item({}))).toBeUndefined();
    expect(pickComparison(item({ comparisons: [] }))).toBeUndefined();
  });

  test("by default it picks the first comparison; an index picks another", () => {
    const picked = pickComparison(
      item({
        comparisons: [
          { label: "first", value: 0.1, kind: "relative" },
          { label: "second", value: 0.9, kind: "relative" },
        ],
      }),
    );
    expect(picked?.comparison.label).toBe("first");
    expect(
      pickComparison(
        item({
          comparisons: [
            { label: "first", value: 0.1, kind: "relative" },
            { label: "second", value: 0.9, kind: "relative" },
          ],
        }),
        1,
      )?.comparison.label,
    ).toBe("second");
  });

  test("own format and sentiment win; otherwise the item's", () => {
    const own = pickComparison(
      item({
        format: { style: "currency", currency: "JPY" },
        sentiment: "positive",
        comparisons: [
          { value: 5, kind: "absolute", format: { style: "decimal" }, sentiment: "negative" },
        ],
      }),
    );
    expect(own?.format).toEqual({ style: "decimal" });
    expect(own?.sentiment).toBe("negative");

    const inherited = pickComparison(
      item({
        format: { style: "currency", currency: "JPY" },
        sentiment: "positive",
        comparisons: [{ value: 5, kind: "absolute" }],
      }),
    );
    expect(inherited?.format).toEqual({
      style: "currency",
      currency: "JPY",
      signDisplay: "exceptZero",
    });
    expect(inherited?.sentiment).toBe("positive");
  });

  const PERCENT = {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  } as const;

  test("relative without its own format is a signed percent with one decimal, whatever the item's format is", () => {
    expect(
      pickComparison(
        item({
          format: { style: "currency", currency: "JPY" },
          comparisons: [{ value: 0.123, kind: "relative" }],
        }),
      )?.format,
    ).toEqual(PERCENT);
    expect(
      pickComparison(
        item({
          format: { style: "percent", maximumFractionDigits: 3 },
          comparisons: [{ value: 0.123, kind: "relative" }],
        }),
      )?.format,
    ).toEqual(PERCENT);
    expect(
      pickComparison(item({ comparisons: [{ value: -0.04, kind: "relative" }] }))?.format,
    ).toEqual(PERCENT);
  });

  test("that default renders +12.3% / -4.0% through Intl (en-US and ja-JP)", () => {
    for (const [value, text] of [
      [0.123, "+12.3%"],
      [-0.04, "-4.0%"],
      [0, "0.0%"],
    ] as const) {
      const format = pickComparison(item({ comparisons: [{ value, kind: "relative" }] }))
        ?.format as Intl.NumberFormatOptions;
      expect(new Intl.NumberFormat("en-US", format).format(value)).toBe(text);
      expect(new Intl.NumberFormat("ja-JP", format).format(value)).toBe(text);
    }
  });

  test("absolute without its own format uses the item's format (ADR 0002), plus exceptZero", () => {
    const picked = pickComparison(
      item({
        format: { style: "percent", maximumFractionDigits: 1 },
        comparisons: [{ value: 5, kind: "absolute" }],
      }),
    );
    expect(picked?.format).toEqual({
      style: "percent",
      maximumFractionDigits: 1,
      signDisplay: "exceptZero",
    });
    expect(pickComparison(item({ comparisons: [{ value: 5, kind: "absolute" }] }))?.format).toEqual(
      { signDisplay: "exceptZero" },
    );
  });

  test("an explicitly given format is passed through untouched", () => {
    const format = { style: "percent", maximumFractionDigits: 2 } as const;
    expect(
      pickComparison(item({ comparisons: [{ value: 0.1, kind: "relative", format }] }))?.format,
    ).toBe(format);
  });

  test("an item format that already sets signDisplay is kept", () => {
    const picked = pickComparison(
      item({ format: { signDisplay: "always" }, comparisons: [{ value: 1, kind: "absolute" }] }),
    );
    expect(picked?.format).toEqual({ signDisplay: "always" });
  });
});

describe("comparisonDirection", () => {
  test("follows the sign of the value", () => {
    expect(comparisonDirection(0.1)).toBe("up");
    expect(comparisonDirection(-0.1)).toBe("down");
    expect(comparisonDirection(0)).toBe("flat");
  });
});

// The fake formatter echoes the format as JSON; SSR escapes its quotes, so undo that for readable assertions.
const grid = (items: KpiItem[], options?: Parameters<typeof makeProps>[1]) =>
  render(withRenderContext(<KpiGrid {...makeProps({ items }, options)} />)).replaceAll(
    "&quot;",
    '"',
  );

describe("kpi_grid block", () => {
  const items: KpiItem[] = [
    {
      label: "Sales",
      value: 12,
      format: { style: "decimal" },
      sentiment: "positive",
      comparisons: [{ label: "MoM", value: 0.124, kind: "relative" }],
    },
    {
      label: "CPA",
      value: 5,
      sentiment: "negative",
      comparisons: [{ label: "MoM", value: 0.15, kind: "relative" }],
    },
    { label: "NPS", value: null, sentiment: "neutral" },
  ];

  test("one list item per KPI with label and value through format.number; null → the formatter's dash", () => {
    const out = grid(items);
    expect(out.match(/<li/g)?.length).toBe(3);
    expect(out).toContain("Sales");
    expect(out).toContain('12|{"style":"decimal"}');
    expect(out).toContain("NPS");
    expect(out).toContain("—");
  });

  test("a comparison shows its label and formatted value (up to three are shown: blocks-kpi-target.test.tsx)", () => {
    const out = grid([
      {
        label: "Sales",
        value: 1,
        format: { style: "percent", maximumFractionDigits: 1 },
        comparisons: [
          { label: "first", value: 0.1, kind: "relative" },
          { label: "second", value: 0.9, kind: "relative" },
        ],
      },
    ]);
    expect(out).toContain("first");
    expect(out).toContain("second");
    // relative with no own format → signed percent, one decimal (not the item's format)
    expect(out).toContain(
      '0.1|{"style":"percent","minimumFractionDigits":1,"maximumFractionDigits":1,"signDisplay":"exceptZero"}',
    );
  });

  test("the comparison is coloured by sentiment, not by the sign of its value", () => {
    const positiveButFalling = grid([
      {
        label: "Churn",
        value: 1,
        sentiment: "positive",
        comparisons: [{ value: -0.2, kind: "absolute" }],
      },
    ]);
    expect(positiveButFalling).toContain("ds:text-positive");
    expect(positiveButFalling).not.toContain("ds:text-negative");
    const negativeButRising = grid([
      {
        label: "CPA",
        value: 1,
        sentiment: "negative",
        comparisons: [{ value: 0.15, kind: "relative" }],
      },
    ]);
    expect(negativeButRising).toContain("ds:text-negative");
    expect(negativeButRising).not.toContain("ds:text-positive");
  });

  test("the direction is shown by an arrow that is hidden from assistive tech, so colour is not the only cue", () => {
    expect(
      grid([{ label: "A", value: 1, comparisons: [{ value: 0.1, kind: "relative" }] }]),
    ).toMatch(/<span aria-hidden="true"[^>]*>▲<\/span>/);
    expect(
      grid([{ label: "A", value: 1, comparisons: [{ value: -0.1, kind: "relative" }] }]),
    ).toMatch(/<span aria-hidden="true"[^>]*>▼<\/span>/);
    const flat = grid([{ label: "A", value: 1, comparisons: [{ value: 0, kind: "relative" }] }]);
    expect(flat).not.toContain("▲");
    expect(flat).not.toContain("▼");
  });

  test("the direction also has screen-reader words (messages), and a flat change has none", () => {
    const up = grid([{ label: "A", value: 1, comparisons: [{ value: 0.1, kind: "relative" }] }]);
    expect(up).toMatch(/<span class="ds:sr-only">Increase<\/span>/);
    const down = grid([{ label: "A", value: 1, comparisons: [{ value: -0.1, kind: "relative" }] }]);
    expect(down).toMatch(/<span class="ds:sr-only">Decrease<\/span>/);
    const flat = grid([{ label: "A", value: 1, comparisons: [{ value: 0, kind: "relative" }] }]);
    expect(flat).not.toContain("ds:sr-only");
  });

  test("a whitespace-only description renders no description element", () => {
    const out = grid(items, { title: "T", description: "   " });
    expect(out).not.toContain("<p");
    expect(grid(items, { description: " \n " })).not.toContain("<header");
  });

  test("narrow tier → 2 columns; other tiers → auto-fit", () => {
    expect(grid(items, { tier: "narrow" })).toContain("ds:grid-cols-2");
    for (const tier of ["medium", "wide", "print"] as const) {
      const out = grid(items, { tier });
      expect(out).not.toContain("ds:grid-cols-2");
      expect(out).toContain("auto-fit");
    }
  });

  test("cards do not split across pages in print", () => {
    expect(grid(items, { target: "print", tier: "print" })).toContain("ds:break-inside-avoid");
  });

  test("the whole block, title included, sits inside one break-inside-avoid root", () => {
    const out = grid(items, { title: "My KPIs", target: "print", tier: "print" });
    expect(out.startsWith('<div class="ds:break-inside-avoid"')).toBe(true);
    expect(out.indexOf("ds:break-inside-avoid")).toBeLessThan(out.indexOf("My KPIs"));
  });

  test("empty items keep the card (title, description) and show messages.empty inside it", () => {
    const out = grid([], { title: "My title", description: "My description" });
    expect(out).toContain("My title");
    expect(out).toContain("My description");
    expect(out).not.toContain("<li");
    expect(out).not.toContain("<ul");
    expect(out).toContain('data-distill-settled="empty"');
    expect(out).toContain("No data");
    expect(out.indexOf("My description")).toBeLessThan(out.indexOf("No data"));
  });

  test("exposes success on its root and shows the title through the card", () => {
    const out = grid(items, { title: "My KPIs" });
    expect(out).toContain('data-distill-settled="success"');
    expect(out).toContain("My KPIs");
  });

  // Fix round 2: each KPI item has its own border, so an outer card frame made a double border.
  describe("no outer card frame (the items carry the only border)", () => {
    const FRAME = [
      "ds:bg-(--ds-card)",
      "ds:rounded-(--ds-radius)",
      "ds:border-(color:--ds-border)",
      "ds:p-4",
      "ds:text-(color:--ds-card-fg)",
    ];
    const frameIn = (html: string) => FRAME.filter((c) => html.includes(c));

    test("kpi_grid has none of the shared Card's frame classes, on screen or in print, with or without items", () => {
      for (const target of ["screen", "print"] as const) {
        expect(
          frameIn(
            grid(items, {
              title: "T",
              description: "D",
              target,
              tier: target === "print" ? "print" : "wide",
            }),
          ),
          target,
        ).toEqual([]);
        expect(
          frameIn(grid([], { title: "T", description: "D", target })),
          `${target} empty`,
        ).toEqual([]);
      }
    });

    test("the KPI items keep their own border", () => {
      expect(grid(items)).toContain("ds:border-border");
      expect(grid(items).match(/<li class="[^"]*ds:border /g)).toHaveLength(items.length);
    });

    test("other blocks keep the card frame (the shared Card is unchanged)", () => {
      const out = render(<Insight {...makeProps({ summary: "S" } as never, { title: "T" })} />);
      expect(frameIn(out)).toEqual(FRAME);
    });

    test("with a title: a named section with an h3; the description has the Card's text styles", () => {
      const out = grid(items, { title: "My KPIs", description: "About them" });
      expect(out).toMatch(/<section aria-labelledby="([^"]+)"/);
      const id = out.match(/<section aria-labelledby="([^"]+)"/)?.[1];
      expect(out).toMatch(
        new RegExp(
          `<h3 id="${id}"[^>]*class="[^"]*ds:text-base[^"]*ds:font-semibold[^"]*">My KPIs</h3>`,
        ),
      );
      expect(out).toMatch(
        /<p class="[^"]*ds:text-sm ds:text-\(color:--ds-muted-fg\)">About them<\/p>/,
      );
    });

    test("no title (absent, empty or whitespace): a section without a name and no h3", () => {
      for (const title of [undefined, "", "   "]) {
        const out = grid(items, { title });
        expect(out, JSON.stringify(title)).toContain("<section");
        expect(out, JSON.stringify(title)).not.toContain("aria-labelledby");
        expect(out, JSON.stringify(title)).not.toContain("<h3");
      }
    });

    test("the break-inside-avoid root and the empty message stay", () => {
      expect(grid(items, { title: "T" }).startsWith('<div class="ds:break-inside-avoid"')).toBe(
        true,
      );
      const empty = grid([], { title: "T", description: "D" });
      expect(empty.startsWith('<div class="ds:break-inside-avoid"')).toBe(true);
      expect(empty).toContain("No data");
    });
  });

  test("handles every mode and target without throwing", () => {
    for (const mode of ["dashboard", "report"] as const)
      for (const target of ["screen", "print"] as const)
        expect(() => grid(items, { mode, target })).not.toThrow();
  });
});
