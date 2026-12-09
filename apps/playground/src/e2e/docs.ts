// Scenario documents for the e2e page (T2.5). Selected by `?scenario=<name>` on /e2e.html; without it the page
// behaves as before (`?sample=...`). Documents are inline here (not under samples/, which every consumer globs).
import type { Column } from "@8sk-tty/distill-schema";

type Doc = Record<string, unknown>;

const META = { title: "e2e", locale: "ja-JP", currency: "JPY", timezone: "Asia/Tokyo" } as const;
const base = (datasets: Record<string, unknown>, children: unknown[]): Doc => ({
  version: "1",
  meta: META,
  datasets,
  root: { id: "root", type: "grid", children },
});
const refColumns = (prefix: string): Column[] => [
  { key: `${prefix}Id`, label: `${prefix}Id`, type: "string" },
  { key: `${prefix}Value`, label: `${prefix}Value`, type: "number" },
];
const refTable = (id: string, dataset: string, title = id) => ({
  id,
  type: "table",
  title,
  dataset,
});
const markdown = (id: string, content: string) => ({ id, type: "markdown", props: { content } });

/** (a) Two ref datasets that share one sourceKey but show different columns. */
const sharedSource = base(
  {
    a: { type: "ref", sourceKey: "shared", columns: refColumns("alpha") },
    b: { type: "ref", sourceKey: "shared", columns: refColumns("beta") },
  },
  [refTable("table-a", "a"), refTable("table-b", "b")],
);

/** (b) A sourceKey that names a member of Object.prototype (?scenario=proto-key&key=__proto__). */
const protoKey = (key: string): Doc =>
  base({ d: { type: "ref", sourceKey: key, columns: refColumns("p") } }, [
    refTable("table-p", "d"),
  ]);

/** Missing resolver: one ref dataset the page registers no resolver for, next to healthy blocks. */
const missingResolver = base(
  { orders: { type: "ref", sourceKey: "orders", columns: refColumns("order") } },
  [
    markdown("intro", "# 前置き\n\n本文は表示される。"),
    refTable("orders-table", "orders"),
    markdown("outro", "おわり"),
  ],
);
/** Same, with a sourceKey that is also a member of Object.prototype (a plain `{}` lookup finds a function). */
const missingResolverProto = base(
  { orders: { type: "ref", sourceKey: "toString", columns: refColumns("order") } },
  [
    markdown("intro", "# 前置き\n\n本文は表示される。"),
    refTable("orders-table", "orders"),
    markdown("outro", "おわり"),
  ],
);

/** Custom blocks (see blocks.tsx): one throws while rendering, one never reports settled. */
const customBlock = (id: string, name: string) => ({
  id,
  type: "custom",
  name,
  title: id,
  props: {},
});
const throwingBlock = base({}, [
  markdown("before", "ブロックの前"),
  customBlock("boom", "e2e-throws"),
  markdown("after", "ブロックの後"),
]);
const asyncBlock = base({}, [
  markdown("fine", "すぐ完了する本文"),
  customBlock("never", "e2e-never-settles"),
]);
/** A switch whose unselected candidate is a block that never settles. It must not hold readiness. */
const hiddenBlocks = base({}, [
  markdown("visible-top", "常に表示"),
  {
    id: "pick",
    type: "switch",
    title: "切替",
    props: { control: "tabs", label: "候補" },
    children: [markdown("shown", "最初の候補"), customBlock("hidden-never", "e2e-never-settles")],
  },
]);

/**
 * Controlled state: a switch of two candidates and an inline table with two sortable columns.
 * The parent owns `state` (see main.tsx, `?scenario=controlled`).
 */
const controlled = base(
  {
    people: {
      type: "inline",
      columns: [
        { key: "name", label: "名前", type: "string" },
        { key: "age", label: "年齢", type: "number" },
      ],
      rows: [
        { name: "Charlie", age: 30 },
        { name: "Alice", age: 40 },
        { name: "Bob", age: 20 },
      ],
    },
  },
  [
    {
      id: "pick",
      type: "switch",
      title: "切替",
      props: { control: "tabs", label: "候補" },
      children: [markdown("first", "最初の候補"), markdown("second", "二番目の候補")],
    },
    { id: "people-table", type: "table", title: "人", dataset: "people" },
  ],
);

/**
 * Time zone check: date-only values and offset datetimes around the 2026-03-08 DST change in Los Angeles.
 * `meta.timezone` is Asia/Tokyo, so `datetime` cells are shown in Tokyo whatever the browser's zone is;
 * date-only cells are calendar days that no zone may shift.
 */
const timezone = base(
  {
    events: {
      type: "inline",
      columns: [
        { key: "name", label: "名前", type: "string" },
        { key: "day", label: "日", type: "date", format: { dateStyle: "medium" } },
        {
          key: "at",
          label: "日時",
          type: "datetime",
          format: { dateStyle: "medium", timeStyle: "short" },
        },
      ],
      rows: [
        // 2026-03-08 00:30 +09:00 is 2026-03-07 07:30 in Los Angeles (PST): the day differs between the zones.
        { name: "early-tokyo", day: "2026-03-08", at: "2026-03-08T00:30:00+09:00" },
        // 2026-03-08 23:30 +09:00 is 14:30 UTC = 2026-03-08 07:30 in Los Angeles (PDT after the change).
        { name: "late-tokyo", day: "2026-03-09", at: "2026-03-08T23:30:00+09:00" },
        { name: "utc-midnight", day: "2026-01-01", at: "2026-01-01T00:00:00Z" },
        { name: "year-end", day: "2026-12-31", at: "2026-12-31T23:59:00-08:00" },
      ],
    },
  },
  [{ id: "events-table", type: "table", title: "イベント", dataset: "events" }],
);

/** The document of a scenario (the "rerender" and "controlled" parents are in main.tsx; "rerender" reuses clean/monthly-report). */
export function scenarioDoc(name: string, params: URLSearchParams): Doc | undefined {
  return name === "proto-key" ? protoKey(params.get("key") ?? "toString") : scenarioDocs[name];
}

const scenarioDocs: Record<string, Doc> = {
  "shared-source": sharedSource,
  "missing-resolver": missingResolver,
  "missing-resolver-proto": missingResolverProto,
  "throwing-block": throwingBlock,
  "async-block": asyncBlock,
  "hidden-blocks": hiddenBlocks,
  controlled,
  timezone,
};
