// M8 message keys (m8.md §3.1) and the compact numbers of §3.2 (spike S20: the engines agree, so there is
// no `Format.scale`; these strings are pinned through the library's own format function).
import { describe, expect, test } from "bun:test";
import { createFormatters, messages } from "../src/i18n/index.ts";
import { mergeMessages } from "../src/i18n/merge.ts";

const M8 = {
  emptyFiltered: ["条件に合うデータがありません", "No data matches the current filters"],
  loadingBlock: ["{title}を読み込み中", "Loading {title}"],
  retryBlock: ["{title}を再試行", "Retry {title}"],
} as const;

describe("M8 message keys", () => {
  test.each(Object.entries(M8))("%s in ja and en", (key, [ja, en]) => {
    const k = key as keyof typeof M8;
    expect(messages.ja[k]).toBe(ja);
    expect(messages.en[k]).toBe(en);
  });

  test("the messages prop overrides them", () => {
    const overrides = { emptyFiltered: "A", loadingBlock: "B {title}", retryBlock: "C {title}" };
    const merged = mergeMessages(messages.ja, overrides);
    expect(merged.diagnostics).toEqual([]);
    expect(merged.messages).toMatchObject(overrides);
  });
});

describe("compact numbers in ja-JP", () => {
  const { number } = createFormatters({ locale: "ja-JP", meta: { title: "t" } });
  const compact = { notation: "compact", maximumFractionDigits: 1 } as const;

  test.each([
    [0, "0"],
    [9999, "9999"],
    [12345, "1.2万"],
    [99999999, "1億"],
    [123456789, "1.2億"],
    [1.2e12, "1.2兆"],
    [-12345, "-1.2万"],
  ])("%d is %s", (value, expected) => {
    expect(number(value, compact)).toBe(expected);
  });

  test("JPY currency uses U+00A5", () => {
    expect(number(12345, { ...compact, style: "currency", currency: "JPY" })).toBe("\u00a51.2万");
  });
});
