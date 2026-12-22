// Slide deck fixtures (SL3, e2e/tests/slides-print.spec.ts).
//   "slides-screen": a screen-mode deck with a print button (button print and Ctrl+P)
//   "slides-direct": the same deck as a `target="print"` mount
//   "slides-two":    two `target="print"` decks on one page
// URL parameters: hostA4=1 adds a host `@page { size: A4 }` to `<head>`, hostA4=after the same rule to the end of
// `<body>` (after the renderer); delay=<ms> delays the resolver of the ref table; slide=<n> opens the screen deck on
// that slide; summary=1 applies a filter (a filter summary in print); banner=1 asks for a newer renderer (the
// `minRenderer` banner); summary=<n> with n > 1 applies n values, for a summary taller than a page. Every deck has
// the class `host-root`, for a spec to style as a host would.
import {
  DistillRenderer,
  useDistillPrint,
  type DistillHandle,
  type Resolver,
  type Row,
  type Target,
} from "@8sk-tty/distill";
import { useEffect, useMemo, useRef, type ReactElement } from "react";

const TOTAL_ROWS = 45;

const section = (
  id: string,
  title: string,
  children: object[],
  template?: string,
  notes?: string,
) => ({
  id,
  type: "section",
  title,
  ...(template ? { layout: { slides: { template } } } : {}),
  ...(notes ? { props: { notes } } : {}),
  children,
});

const markdown = (id: string, content: string) => ({ id, type: "markdown", props: { content } });

const deckDocument = {
  version: "1",
  meta: { title: "Slides print", locale: "ja", confidentiality: "Internal" },
  datasets: {
    monthly: {
      type: "inline",
      columns: [
        { key: "k", type: "string" },
        { key: "v", type: "number" },
      ],
      rows: [
        { k: "a", v: 1 },
        { k: "b", v: 2 },
      ],
    },
    big: {
      type: "ref",
      sourceKey: "big",
      columns: [
        { key: "name", label: "Name", type: "string" },
        { key: "amount", label: "Amount", type: "number" },
      ],
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      section("s1", "表紙", [markdown("m1", "期間の概要")], "cover"),
      section(
        "s2",
        "概要",
        [
          {
            id: "kpi",
            type: "kpi_grid",
            title: "指標",
            props: {
              items: [
                { label: "A", value: 1 },
                { label: "B", value: 2 },
              ],
            },
          },
          {
            id: "chart",
            type: "chart",
            title: "月次",
            dataset: "monthly",
            props: { chartType: "bar", x: "k", series: [{ field: "v", label: "v" }] },
          },
        ],
        "kpi-chart",
        "SPEAKER-NOTE-SECTION",
      ),
      section("s3", "所感", [
        {
          id: "insight",
          type: "insight",
          title: "サマリー",
          props: {
            summary: "SUMMARY-BODY",
            highlights: [{ text: "SPEAKER-NOTE-HIGHLIGHT" }],
            concerns: [{ text: "SPEAKER-NOTE-CONCERN" }],
          },
        },
      ]),
      section("s4", "明細", [{ id: "rows", type: "table", title: "一覧", dataset: "big" }]),
      // one paragraph cannot be split, so it overflows its slide
      section("s5", "長文", [markdown("long", "とても長い一段落の本文です。".repeat(400))]),
    ],
  },
};

/** The document with what the URL asks for above the deck: a filter summary, the `minRenderer` banner. */
function introDocument() {
  const values = Number(params().get("summary") ?? 0);
  return {
    ...deckDocument,
    ...(params().get("banner") === "1" ? { minRenderer: "99.0.0" } : {}),
    // bound to no dataset: the summary shows and no row changes
    ...(values > 0
      ? {
          filters: [
            {
              id: "area",
              type: "multi_select",
              label: "SUMMARY-LABEL",
              options: filterValues(values),
              defaultValue: filterValues(values),
              bindings: [],
            },
          ],
        }
      : {}),
  };
}

const filterValues = (n: number) => Array.from({ length: n }, (_, i) => `value-${i + 1}`);

function resolver(delay: number): Resolver {
  return async ({ page, pageSize }) => {
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    const rows: Row[] = [];
    for (let i = page * pageSize; i < Math.min((page + 1) * pageSize, TOTAL_ROWS); i++)
      rows.push({ name: `row-${i + 1}`, amount: i + 1 });
    return { rows, total: TOTAL_ROWS };
  };
}

const params = () => new URLSearchParams(location.search);

/**
 * The host's own A4 rule, unlayered: in `<head>` where an app's stylesheets are, or at the end of `<body>`, after the
 * renderer's own `@page` (Chromium takes the later of two `@page` rules unless the other is `!important`).
 */
function useHostA4(ready: boolean) {
  useEffect(() => {
    const where = params().get("hostA4");
    if (!ready || (where !== "1" && where !== "after")) return;
    const style = document.createElement("style");
    style.setAttribute("data-host-a4", "");
    style.textContent = "@page { size: A4; margin: 12mm; }";
    (where === "after" ? document.body : document.head).appendChild(style);
    return () => style.remove();
  }, [ready]);
}

function Deck({ target, handle }: { target: Target; handle?: React.Ref<DistillHandle> }) {
  const resolvers = useMemo(() => ({ big: resolver(Number(params().get("delay") ?? 0)) }), []);
  const doc = useMemo(() => introDocument(), []);
  return (
    <DistillRenderer
      ref={handle}
      className="host-root"
      document={doc}
      mode="slides"
      target={target}
      resolvers={resolvers}
      defaultState={{ switch: {}, sort: {}, slide: Number(params().get("slide") ?? 0) }}
      editable
      onBlockEdit={async () => {}}
    />
  );
}

function ScreenDeck(): ReactElement {
  const ref = useRef<DistillHandle>(null);
  const { print } = useDistillPrint(ref);
  useHostA4(true);
  return (
    <div>
      {/* The host hides its own button in print: Ctrl+P prints the page as it is. */}
      <style>{"@media print { [data-host-ui] { display: none } }"}</style>
      <button data-host-ui id="print-button" type="button" onClick={() => void print()}>
        print
      </button>
      <Deck target="screen" handle={ref} />
    </div>
  );
}

function DirectDecks({ count }: { count: number }): ReactElement {
  useHostA4(true);
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Deck key={i} target="print" />
      ))}
    </>
  );
}

export const fixtures: Record<string, () => ReactElement> = {
  "slides-screen": () => <ScreenDeck />,
  "slides-direct": () => <DirectDecks count={1} />,
  "slides-two": () => <DirectDecks count={2} />,
};
