import { afterEach, describe, expect, test } from "bun:test";
import { isCellValueValid, type Column, type Meta } from "@8sk-tty/distill-schema";
import { createFormatters, getMessages, interpolate, messages } from "../src/i18n/index.ts";

const meta = (m: Partial<Meta> = {}): Meta => ({ title: "t", ...m });
const col = (type: Column["type"], format?: Column["format"]): Column =>
  ({ key: "k", type, ...(format ? { format } : {}) }) as Column;
const codepoints = (s: string) => [...s].map((c) => c.codePointAt(0)!.toString(16));

describe("effective locale and time zone", () => {
  test("locale prop > meta.locale > en-US", () => {
    expect(createFormatters({ locale: "ja-JP", meta: meta({ locale: "en-US" }) }).locale).toBe(
      "ja-JP",
    );
    expect(createFormatters({ meta: meta({ locale: "ja-JP" }) }).locale).toBe("ja-JP");
    expect(createFormatters({ locale: undefined, meta: meta() }).locale).toBe("en-US");
  });

  test("an invalid locale falls back to the next candidate and never throws", () => {
    expect(
      createFormatters({ locale: "not a locale!", meta: meta({ locale: "ja-JP" }) }).locale,
    ).toBe("ja-JP");
    const f = createFormatters({ locale: "@@", meta: meta({ locale: "##" }) });
    expect(f.locale).toBe("en-US");
    expect(f.number(1234.5)).toBe("1,234.5");
  });

  test("a well-formed locale that Intl does not support is skipped (explicit en-US, not the runtime default)", () => {
    for (const bad of ["xx", "zz", "xx-YY"]) {
      expect(Intl.NumberFormat.supportedLocalesOf(bad)).toEqual([]); // the premise in this runtime
      expect(createFormatters({ locale: bad, meta: meta({ locale: "ja-JP" }) }).locale).toBe(
        "ja-JP",
      );
      expect(createFormatters({ locale: "ja-JP", meta: meta({ locale: bad }) }).locale).toBe(
        "ja-JP",
      );
      const f = createFormatters({ locale: bad, meta: meta({ locale: bad }) });
      expect(f.locale).toBe("en-US");
      expect(f.number(1234567.5)).toBe(new Intl.NumberFormat("en-US").format(1234567.5));
      expect(f.date("2026-03-01")).toBe("Mar 1, 2026");
    }
  });

  test("a supported locale is kept as the effective locale", () => {
    expect(createFormatters({ locale: "ja-JP", meta: meta() }).locale).toBe("ja-JP");
    expect(createFormatters({ locale: "de-DE", meta: meta() }).number(1234.5)).toBe("1.234,5");
  });

  test("meta.timezone, else UTC; an invalid zone falls back to UTC", () => {
    expect(createFormatters({ meta: meta({ timezone: "Asia/Tokyo" }) }).timeZone).toBe(
      "Asia/Tokyo",
    );
    expect(createFormatters({ meta: meta() }).timeZone).toBe("UTC");
    const f = createFormatters({ locale: "en-US", meta: meta({ timezone: "Mars/Olympus" }) });
    expect(f.timeZone).toBe("UTC");
    expect(f.datetime("2026-03-01T00:30:00+09:00")).toContain("Feb 28, 2026");
  });
});

describe("number()", () => {
  const en = createFormatters({ locale: "en-US", meta: meta({ currency: "USD" }) });
  const ja = createFormatters({ locale: "ja-JP", meta: meta({ currency: "JPY" }) });

  test("null and non-finite numbers are a dash", () => {
    expect(en.number(null)).toBe("—");
    expect(en.number(Number.NaN)).toBe("—");
    expect(en.number(Number.POSITIVE_INFINITY)).toBe("—");
    expect(en.number(Number.NEGATIVE_INFINITY)).toBe("—");
  });

  test("plain decimal, grouping, negative, zero", () => {
    expect(en.number(1234567.891)).toBe("1,234,567.891");
    expect(en.number(0)).toBe("0");
    expect(en.number(-1234.5)).toBe("-1,234.5");
    expect(en.number(1234567, { useGrouping: false })).toBe("1234567");
  });

  test("digits", () => {
    expect(en.number(1.5, { minimumFractionDigits: 2 })).toBe("1.50");
    expect(en.number(1.23456, { maximumFractionDigits: 2 })).toBe("1.23");
    expect(en.number(1.23456, { minimumFractionDigits: 1, maximumFractionDigits: 3 })).toBe(
      "1.235",
    );
  });

  test("percent and sign display", () => {
    expect(en.number(0.1234, { style: "percent", maximumFractionDigits: 1 })).toBe("12.3%");
    expect(en.number(5, { signDisplay: "always" })).toBe("+5");
    expect(en.number(0, { signDisplay: "exceptZero" })).toBe("0");
    expect(en.number(-5, { signDisplay: "never" })).toBe("5");
  });

  test("compact notation follows the locale", () => {
    expect(en.number(12_345_678, { notation: "compact" })).toBe("12M");
    expect(ja.number(12_345_678, { notation: "compact" })).toBe("1235万");
  });

  test("unit style", () => {
    expect(en.number(5, { style: "unit", unit: "kilometer" })).toBe("5 km");
  });

  test("currency: format.currency > meta.currency", () => {
    expect(en.number(1234.5, { style: "currency" })).toBe("$1,234.50");
    expect(en.number(1234.5, { style: "currency", currency: "EUR" })).toBe("€1,234.50");
  });

  test("ja-JP yen: always U+00A5, whatever sign the runtime's ICU gives", () => {
    // Bun on macOS gives U+00A5; Node, Chromium and Bun on Linux give U+FFE5. The output must not
    // depend on the runtime (same JSON → same text, and no SSR/hydration mismatch).
    const out = ja.number(1234, { style: "currency" });
    expect(codepoints(out)).toEqual(["a5", "31", "2c", "32", "33", "34"]);
    expect(out).toBe("\u00a51,234");
  });

  test("a full-width yen from Intl is rewritten to U+00A5 (any runtime)", () => {
    const Real = Intl.NumberFormat;
    class FullWidth extends Real {
      override format(value: number | bigint): string {
        return (
          super.format(value).replace(/\u00a5/g, "\uffe5") +
          (this.resolvedOptions().style === "currency" ? "" : "\uffe5")
        );
      }
    }
    (Intl as { NumberFormat: unknown }).NumberFormat = FullWidth;
    try {
      const f = createFormatters({ locale: "ja-JP", meta: meta({ currency: "JPY" }) });
      expect(f.number(1234, { style: "currency" })).toBe("\u00a51,234");
      expect(f.number(-5, { style: "currency" })).toBe("-\u00a55");
      expect(f.cell(1234, col("number", { style: "currency" }))).toBe("\u00a51,234");
      // Only currency output is normalized; other styles stay exactly as Intl gives them.
      expect(f.number(1234)).toBe(new FullWidth("ja-JP").format(1234));
    } finally {
      (Intl as { NumberFormat: unknown }).NumberFormat = Real;
    }
  });

  test("a currency style with no currency anywhere is a plain decimal, never a throw", () => {
    const none = createFormatters({ locale: "en-US", meta: meta() });
    expect(none.number(1234.5, { style: "currency" })).toBe("1,234.5");
  });

  test("a unit style without a unit, or with an unsupported unit, is a plain decimal", () => {
    expect(en.number(5, { style: "unit" })).toBe("5");
    expect(en.number(5, { style: "unit", unit: "parsec-of-doom" })).toBe("5");
  });

  test("an invalid format never throws: it falls back to the plain number", () => {
    expect(en.number(1.5, { minimumFractionDigits: 5, maximumFractionDigits: 2 })).toBe("1.5");
    const bad = [
      { style: "scientific" },
      { notation: "engineering" },
      { signDisplay: "sometimes" },
      { minimumFractionDigits: -1 },
      { maximumFractionDigits: 21 },
      { maximumFractionDigits: 1.5 },
      { maximumFractionDigits: "2" },
      { useGrouping: "yes" },
      { currency: "usd" },
      { style: "currency", currency: "dollars" },
    ];
    for (const format of bad) {
      expect(() => en.number(1234.5, format as never)).not.toThrow();
    }
    expect(en.number(1234.5, { style: "scientific" } as never)).toBe("1,234.5");
    expect(en.number(1234.5, { maximumFractionDigits: 21 } as never)).toBe("1,234.5");
    // unknown keys are dropped, valid ones still apply
    expect(en.number(1234.5, { maximumFractionDigits: 0, foo: 1 } as never)).toBe("1,235");
  });

  test("dateStyle / timeStyle on a number are ignored", () => {
    expect(en.number(1234.5, { dateStyle: "long", timeStyle: "short" })).toBe("1,234.5");
  });

  test("the same inputs give the same output (cache is invisible)", () => {
    const a = en.number(1234.5, { style: "currency", currency: "EUR" });
    const b = en.number(1234.5, { style: "currency", currency: "EUR" });
    expect(a).toBe(b);
    expect(
      createFormatters({ locale: "en-US", meta: meta() }).number(1234.5, {
        style: "currency",
        currency: "EUR",
      }),
    ).toBe(a);
  });
});

describe("date(): a calendar day, never shifted by the time zone", () => {
  const original = process.env.TZ;
  afterEach(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });

  const en = createFormatters({ locale: "en-US", meta: meta({ timezone: "America/Los_Angeles" }) });
  const ja = createFormatters({ locale: "ja-JP", meta: meta({ timezone: "Asia/Tokyo" }) });

  test("default is the medium style", () => {
    expect(en.date("2026-03-01")).toBe("Mar 1, 2026");
    expect(ja.date("2026-03-01")).toBe("2026/03/01");
  });

  test("date styles", () => {
    expect(en.date("2026-03-01", { dateStyle: "full" })).toBe("Sunday, March 1, 2026");
    expect(en.date("2026-03-01", { dateStyle: "long" })).toBe("March 1, 2026");
    expect(en.date("2026-03-01", { dateStyle: "short" })).toBe("3/1/26");
    expect(ja.date("2026-03-01", { dateStyle: "long" })).toBe("2026年3月1日");
  });

  test("timeStyle on a date is ignored", () => {
    expect(en.date("2026-03-01", { timeStyle: "short" })).toBe("Mar 1, 2026");
    expect(en.date("2026-03-01", { dateStyle: "long", timeStyle: "short" })).toBe("March 1, 2026");
  });

  // Each case sets the process time zone, proves it took effect, then formats.
  const zones: [string, number][] = [
    ["America/Los_Angeles", 480], // UTC-8 on 2026-01-15
    ["Asia/Tokyo", -540],
    ["Pacific/Kiritimati", -840], // UTC+14
    ["Pacific/Pago_Pago", 660], // UTC-11
  ];
  for (const [tz, offsetOnJan15] of zones) {
    test(`unchanged when the process time zone is ${tz}`, () => {
      process.env.TZ = tz;
      expect(new Date(2026, 0, 15, 12).getTimezoneOffset()).toBe(offsetOnJan15); // TZ really took effect
      for (const day of [
        "2026-03-01",
        "2026-03-08",
        "2026-03-29",
        "2026-11-01",
        "2026-12-31",
        "2026-01-01",
      ]) {
        const [y, m, d] = day.split("-").map(Number);
        const out = en.date(day, { dateStyle: "long" });
        const monthName = new Date(Date.UTC(y!, m! - 1, 1)).toLocaleString("en-US", {
          month: "long",
          timeZone: "UTC",
        });
        expect(out).toBe(`${monthName} ${d}, ${y}`);
      }
      expect(ja.date("2026-03-01")).toBe("2026/03/01");
    });
  }

  test("a day near a DST change stays that day (spring forward and fall back)", () => {
    process.env.TZ = "America/Los_Angeles";
    expect(new Date(2026, 6, 1).getTimezoneOffset()).toBe(420);
    expect(en.date("2026-03-08", { dateStyle: "long" })).toBe("March 8, 2026");
    expect(en.date("2026-03-09", { dateStyle: "long" })).toBe("March 9, 2026");
    expect(en.date("2026-11-01", { dateStyle: "long" })).toBe("November 1, 2026");
  });

  test("invalid dates are a dash (shape and real calendar)", () => {
    for (const v of [
      "",
      "2026-02-30",
      "2026-13-01",
      "2026-00-10",
      "2026-3-1",
      "2026/03/01",
      "2026-03-01T00:00:00Z",
      "yesterday",
      " 2026-03-01",
    ]) {
      expect(en.date(v)).toBe("—");
    }
    expect(en.date(undefined as never)).toBe("—");
    expect(en.date(20260301 as never)).toBe("—");
  });

  test("a leap day is valid only in leap years", () => {
    expect(en.date("2028-02-29", { dateStyle: "long" })).toBe("February 29, 2028");
    expect(en.date("2026-02-29")).toBe("—");
  });

  test("years below 100 are not shifted into 19xx", () => {
    expect(en.date("0050-06-15", { dateStyle: "long" })).toContain("50");
    expect(en.date("0050-06-15", { dateStyle: "long" })).not.toContain("1950");
  });
});

describe("datetime(): an instant shown in meta.timezone", () => {
  test("+09:00 midnight-ish is the previous day in Los Angeles", () => {
    const la = createFormatters({
      locale: "en-US",
      meta: meta({ timezone: "America/Los_Angeles" }),
    });
    const out = la.datetime("2026-03-01T00:30:00+09:00");
    expect(out).toContain("Feb 28, 2026");
    expect(out).toContain("7:30");
    expect(out).toContain("AM");
  });

  test("the same instant in Tokyo", () => {
    const tokyo = createFormatters({ locale: "ja-JP", meta: meta({ timezone: "Asia/Tokyo" }) });
    const out = tokyo.datetime("2026-03-01T00:30:00+09:00");
    expect(out).toContain("2026/03/01");
    expect(out).toContain("0:30");
  });

  test("Z and fractional seconds are accepted; the default zone is UTC", () => {
    const utc = createFormatters({ locale: "en-US", meta: meta() });
    expect(utc.datetime("2026-03-01T12:00:00Z")).toContain("Mar 1, 2026");
    expect(utc.datetime("2026-03-01T12:00:00.123Z")).toContain("12:00");
    expect(utc.datetime("2026-03-01T23:30:00-05:00")).toContain("Mar 2, 2026"); // 04:30 UTC next day
  });

  test("styles: only given styles override the defaults", () => {
    const utc = createFormatters({ locale: "en-US", meta: meta() });
    expect(utc.datetime("2026-03-01T12:00:00Z", { dateStyle: "long" })).toContain("March 1, 2026");
    expect(
      utc.datetime("2026-03-01T12:00:00Z", { dateStyle: "short", timeStyle: "short" }),
    ).toContain("3/1/26");
  });

  test("an offset is required: a bare local datetime is a dash", () => {
    const utc = createFormatters({ locale: "en-US", meta: meta() });
    expect(utc.datetime("2026-03-01T12:00:00")).toBe("—");
    expect(utc.datetime("2026-03-01")).toBe("—");
    expect(utc.datetime("")).toBe("—");
    expect(utc.datetime("2026-13-01T12:00:00Z")).toBe("—");
    expect(utc.datetime("2026-02-30T12:00:00Z")).toBe("—");
    expect(utc.datetime("2026-03-01T25:00:00Z")).toBe("—");
    expect(utc.datetime(null as never)).toBe("—");
  });
});

describe("cell()", () => {
  const ja = createFormatters({
    locale: "ja-JP",
    meta: meta({ currency: "JPY", timezone: "Asia/Tokyo" }),
  });
  const en = createFormatters({
    locale: "en-US",
    meta: meta({ currency: "USD", timezone: "UTC" }),
  });

  test("missing is a dash for every type, and never throws", () => {
    for (const type of ["string", "number", "boolean", "date", "datetime"] as const) {
      expect(ja.cell(null, col(type))).toBe("—");
      expect(ja.cell(undefined, col(type))).toBe("—");
    }
  });

  test("number columns use the column format and meta.currency", () => {
    expect(en.cell(1234.5, col("number"))).toBe("1,234.5");
    expect(en.cell(1234.5, col("number", { style: "currency" }))).toBe("$1,234.50");
    expect(ja.cell(1234, col("number", { style: "currency" }))).toBe("\u00a51,234");
    expect(ja.cell(0.256, col("number", { style: "percent" }))).toBe("26%");
    expect(ja.cell(0, col("number"))).toBe("0");
  });

  test("date and datetime columns", () => {
    expect(en.cell("2026-03-01", col("date"))).toBe("Mar 1, 2026");
    expect(ja.cell("2026-03-01", col("date", { dateStyle: "long" }))).toBe("2026年3月1日");
    expect(en.cell("2026-03-01T12:00:00Z", col("datetime"))).toContain("Mar 1, 2026");
  });

  test("string columns show strings; boolean columns show true / false", () => {
    expect(ja.cell("東京", col("string"))).toBe("東京");
    expect(ja.cell("", col("string"))).toBe("");
    expect(ja.cell(true, col("boolean"))).toBe("true");
    expect(ja.cell(false, col("boolean"))).toBe("false");
  });

  test("a value that does not match the column type is a dash (ADR 0002)", () => {
    expect(en.cell("abc", col("number"))).toBe("—");
    expect(en.cell("12", col("number"))).toBe("—");
    expect(en.cell(true, col("number"))).toBe("—");
    expect(en.cell(Number.NaN, col("number"))).toBe("—");
    expect(en.cell(12, col("date"))).toBe("—");
    expect(en.cell("2026-02-30", col("date"))).toBe("—");
    expect(en.cell("2026-03-01", col("datetime"))).toBe("—");
    expect(en.cell(1, col("string"))).toBe("—");
    expect(en.cell("yes", col("boolean"))).toBe("—");
    expect(en.cell({ a: 1 }, col("string"))).toBe("—");
    expect(en.cell([1], col("number"))).toBe("—");
  });

  test("validity comes from the schema (isCellValueValid): strings it rejects show a dash", () => {
    const dt = col("datetime");
    expect(en.cell("2026-01-01T10:00:00Z", dt)).toContain("Jan 1, 2026"); // valid
    expect(en.cell("2026-01-01T10:00:00+09:00", dt)).toContain("Jan 1, 2026");
    for (const bad of [
      "2026-01-01T10:00Z",
      "2026-01-01T10:00:00+0900",
      "2026-01-01t10:00:00z",
      "2026-01-01T10:00:00z",
      "2026-01-01 10:00:00Z",
    ]) {
      expect(isCellValueValid("datetime", bad)).toBe(false); // the premise: the schema calls it invalid
      expect(en.cell(bad, dt)).toBe("—");
    }
    expect(isCellValueValid("date", "2026-1-1")).toBe(false);
    expect(en.cell("2026-1-1", col("date"))).toBe("—");
    expect(en.cell(Number.POSITIVE_INFINITY, col("number"))).toBe("—");
  });

  test("datetime() itself stays lenient (the gate is cell())", () => {
    expect(en.datetime("2026-01-01T10:00:00+0900")).toContain("Jan 1, 2026");
  });

  test("an unknown column type (a later schema) shows primitives as text and never throws", () => {
    const future = { key: "k", type: "money" } as unknown as Column;
    expect(en.cell("x", future)).toBe("x");
    expect(en.cell(5, future)).toBe("5");
    expect(en.cell({}, future)).toBe("—");
  });

  test("a bad format on a column falls back and never throws", () => {
    expect(en.cell(1234.5, col("number", { style: "currency", currency: "ZZZZ" }))).not.toBe("");
    expect(() =>
      en.cell("2026-03-01", col("date", { dateStyle: "gigantic" } as never)),
    ).not.toThrow();
    expect(en.cell("2026-03-01", col("date", { dateStyle: "gigantic" } as never))).toBe(
      "Mar 1, 2026",
    );
  });
});

describe("Intl instances are cached per createFormatters call", () => {
  function counting<T extends object>(target: T, onConstruct: () => void): T {
    return new Proxy(target, {
      construct(t, args, newTarget) {
        onConstruct();
        return Reflect.construct(t as never, args, newTarget);
      },
    });
  }

  test("formatting 1000+ cells constructs one Intl object per distinct option set", () => {
    const originalNumber = Intl.NumberFormat;
    const originalDate = Intl.DateTimeFormat;
    let numberCount = 0;
    let dateCount = 0;
    try {
      Intl.NumberFormat = counting(originalNumber, () => numberCount++);
      Intl.DateTimeFormat = counting(originalDate, () => dateCount++);
      const f = createFormatters({
        locale: "ja-JP",
        meta: meta({ currency: "JPY", timezone: "Asia/Tokyo" }),
      });
      const baseline = { number: numberCount, date: dateCount };
      const columns = [
        col("number"),
        col("number", { style: "currency" }),
        col("number", { style: "percent" }),
        col("date"),
        col("datetime"),
      ];
      const values: unknown[] = [1234.5, 99000, 0.25, "2026-03-01", "2026-03-01T12:00:00+09:00"];
      for (let row = 0; row < 250; row++) {
        for (let c = 0; c < columns.length; c++) f.cell(values[c], columns[c]!);
      }
      // 3 number option sets (plain, currency, percent), 2 date options (date in UTC, datetime in the zone)
      expect(numberCount - baseline.number).toBe(3);
      expect(dateCount - baseline.date).toBe(2);
    } finally {
      Intl.NumberFormat = originalNumber;
      Intl.DateTimeFormat = originalDate;
    }
    expect(Intl.NumberFormat).toBe(originalNumber);
  });
});

describe("getMessages()", () => {
  test("ja for ja locales, en for everything else", () => {
    expect(getMessages("ja")).toBe(messages.ja);
    expect(getMessages("ja-JP")).toBe(messages.ja);
    expect(getMessages("JA-jp")).toBe(messages.ja);
    expect(getMessages("ja_JP")).toBe(messages.ja);
    expect(getMessages("en-US")).toBe(messages.en);
    expect(getMessages("fr-FR")).toBe(messages.en);
    expect(getMessages("jv-ID")).toBe(messages.en); // Javanese is not Japanese
    expect(getMessages("jaxx")).toBe(messages.en);
  });

  test("unknown or missing locale is en and never throws", () => {
    expect(getMessages("")).toBe(messages.en);
    expect(getMessages(undefined as never)).toBe(messages.en);
    expect(getMessages(null as never)).toBe(messages.en);
    expect(getMessages(42 as never)).toBe(messages.en);
  });

  test("ja and en have the same keys and non-empty strings", () => {
    expect(Object.keys(messages.ja).sort()).toEqual(Object.keys(messages.en).sort());
    for (const lang of [messages.ja, messages.en])
      for (const v of Object.values(lang)) expect(v.length).toBeGreaterThan(0);
  });

  test("the accessible-name strings exist in both languages; sortBy takes the column label", () => {
    for (const lang of [messages.ja, messages.en]) {
      for (const key of [
        "insightExpand",
        "insightCollapse",
        "highlightsLabel",
        "concernsLabel",
        "kpiIncrease",
        "kpiDecrease",
        "tableRegion",
      ] as const) {
        expect(lang[key].trim().length).toBeGreaterThan(0);
      }
      expect(lang.sortBy).toContain("{label}");
    }
    expect(interpolate(messages.en.sortBy, { label: "Sales" })).toBe("Sort by Sales");
    expect(interpolate(messages.ja.sortBy, { label: "売上" })).toContain("売上");
  });

  // v0.2 (ADR 0002 D): every key and the placeholders its callers fill in.
  const V02_STRINGS = {
    filtersLabel: [],
    filtersShow: [],
    filtersHide: [],
    filtersActiveCount: ["count"],
    filterApply: [],
    filterClear: [],
    filterClearAll: [],
    filterAll: [],
    filterSelectPlaceholder: [],
    filterSelectedCount: ["count"],
    filterNoOptions: [],
    filterDateFrom: [],
    filterDateTo: [],
    filterDateOrder: [],
    filterSearchPlaceholder: [],
    conditionsLabel: [],
    conditionItem: ["label", "value"],
    conditionSeparator: [],
    conditionValueSeparator: [],
    conditionDateRange: ["from", "to"],
    conditionDateFrom: ["from"],
    conditionDateTo: ["to"],
    conditionSearch: ["value"],
    pageBreak: [],
    continuedPage: ["current", "total"],
    tableToolbar: [],
    csvExport: [],
    csvExporting: [],
    csvTruncated: ["count"],
    csvFailed: [],
    csvExported: [],
    tableView: [],
    tableViewRows: [],
    tableViewCards: [],
    sortSelect: [],
    sortDefault: [],
    sortAscending: ["label"],
    sortDescending: ["label"],
    totalRow: [],
    coverPeriod: [],
    coverAuthor: [],
    coverGeneratedAt: [],
    coverConfidentiality: [],
  } as const;

  test("v0.2 strings exist in both languages with the same placeholders", () => {
    for (const lang of [messages.ja, messages.en]) {
      for (const [key, names] of Object.entries(V02_STRINGS)) {
        const text = lang[key as keyof typeof V02_STRINGS];
        expect({ key, empty: !text }).toEqual({ key, empty: false });
        const found = [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
        expect({ key, found }).toEqual({ key, found: [...names].sort() });
      }
    }
  });

  test("the strings the ADR spells out", () => {
    expect(messages.ja.totalRow).toBe("合計");
    expect(messages.en.totalRow).toBe("Total");
    expect(interpolate(messages.ja.continuedPage, { current: 2, total: 3 })).toBe("続き 2/3");
  });

  test("placeholders stay in the templates callers substitute inline", () => {
    expect(messages.ja.omittedRows).toContain("{count}");
    expect(messages.en.omittedRows).toContain("{count}");
    expect(messages.ja.currentCandidate).toContain("{label}");
    expect(messages.en.currentCandidate).toContain("{label}");
    expect(messages.ja.rendererTooOld).toContain("{version}");
    expect(messages.en.rendererTooOld).toContain("{version}");
    expect(messages.en.omittedRows.replace("{count}", String(12))).toBe("12 more rows");
  });
});

describe("interpolate() (kept from the stage-0 stub)", () => {
  test("replaces known placeholders and leaves unknown ones", () => {
    expect(interpolate("{count} rows of {label}", { count: 3, label: "x" })).toBe("3 rows of x");
    expect(interpolate("{missing}", {})).toBe("{missing}");
  });
});
