// mode="slides" before the deck is read and when it cannot be read (docs/design/v1/m10-rc7.md 4). Everywhere else it is
// read before the tests start (`helpers/load-deck.ts`).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { act, createRef, StrictMode, type ReactNode, useEffect } from "react";
import type { Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { rechartsPart } from "../src/blocks/chart/recharts-lazy.ts";
import { type DistillErrorEvent, type DistillHandle, DistillRenderer } from "../src/index.ts";
import { getMessages } from "../src/i18n/index.ts";
import { createLazyPart } from "../src/lazy/lazy-part.ts";
import type { SharedHold } from "../src/ready/index.tsx";
import type { Deadline } from "../src/slides/deadline.ts";
import { SlidesDeck } from "../src/slides/deck.tsx";
import { deckPart } from "../src/slides/deck-lazy.ts";
import { FakeElement, installFakeDom, type FakeDom } from "./fake-dom.ts";

type Deck = (props: { deadline: Deadline; hold: SharedHold }) => ReactNode;
interface Read {
  answer(): void;
  refuse(): void;
}

/** What the measuring of the real deck reads, beyond the fake DOM. */
const LAYOUT: PropertyDescriptorMap = {
  children: {
    configurable: true,
    get(this: FakeElement) {
      return this.childNodes.filter((c) => c instanceof FakeElement);
    },
  },
  offsetWidth: {
    configurable: true,
    get(this: FakeElement) {
      return this.box.width;
    },
  },
};

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
const loadedDeck = { ...deckPart };
const loadedCharts = { ...rechartsPart };
beforeAll(async () => {
  dom = installFakeDom();
  Object.defineProperties(FakeElement.prototype, LAYOUT);
  createRoot = (await import("react-dom/client")).createRoot;
});
afterAll(() => {
  Object.assign(deckPart, loadedDeck);
  Object.assign(rechartsPart, loadedCharts);
  for (const key of Object.keys(LAYOUT)) Reflect.deleteProperty(FakeElement.prototype, key);
  dom.restore();
});

/** The reads asked for so far, each answered by the test. */
let reads: Read[] = [];
let chartReads: Read[] = [];
const roots: Root[] = [];
let deck: Deck;
const seen: Deadline[] = [];
/** A deck that is planned as soon as it is there. */
const Planned: Deck = ({ deadline, hold }) => {
  seen.push(deadline);
  useEffect(() => hold.set(false), [hold]);
  return <div data-planned="" />;
};
const readInto = (list: Read[], part: () => unknown) => () =>
  new Promise<never>((resolve, reject) => {
    list.push({
      answer: () => resolve(part() as never),
      refuse: () => reject(new Error("404")),
    });
  });
beforeEach(() => {
  reads = [];
  chartReads = [];
  seen.length = 0;
  deck = Planned;
  Object.assign(
    deckPart,
    createLazyPart(
      "slides",
      readInto(reads, () => deck),
    ),
  );
  Object.assign(
    rechartsPart,
    createLazyPart(
      "chart drawing",
      readInto(chartReads, () => () => null),
    ),
  );
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
});

const text = (id: string, content = "t") => ({ id, type: "markdown", props: { content } });
const chart = {
  id: "c1",
  type: "chart",
  dataset: "d",
  props: { chartType: "bar", x: "a", series: [{ field: "b" }] },
};
const documentOf = (children: unknown[], more: object = {}) => ({
  version: "1",
  meta: { title: "t" },
  datasets: {
    d: {
      type: "inline",
      columns: [
        { key: "a", label: "A", type: "string" },
        { key: "b", label: "B", type: "number" },
      ],
      rows: [{ a: "x", b: 2 }],
    },
  },
  root: { id: "root", type: "grid", children },
  ...more,
});

const settle = (ms = 80) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const answer = (list: Read[], n: number) => act(async () => list[n]!.answer());
/** Refuses the read and the one that follows by itself: the attempt fails. */
async function failAttempt(list: Read[] = reads) {
  const n = list.length - 1;
  await act(async () => list[n]!.refuse());
  await act(async () => list[n + 1]!.refuse());
}

function open(
  props: Partial<Parameters<typeof DistillRenderer>[0]> = {},
  wrap: (node: ReactNode) => ReactNode = (node) => node,
) {
  const ready: number[] = [];
  const told: string[] = [];
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  const show = (next: typeof props) =>
    act(() =>
      root.render(
        wrap(
          <DistillRenderer
            document={documentOf([text("m")])}
            mode="slides"
            locale="en"
            onReady={({ errors }) => ready.push(errors)}
            onError={(event: DistillErrorEvent) => {
              if (event.kind === "render") told.push(`render ${event.blockId}`);
              if (event.kind === "diagnostics")
                for (const d of event.diagnostics) told.push(`${d.code} ${d.blockId ?? ""}`);
            }}
            {...props}
            {...next}
          />,
        ),
      ),
    );
  show({});
  const having = (name: string) => element.find((el) => el.hasAttribute(name)).length;
  return {
    ready,
    told,
    show,
    element,
    planned: () => having("data-planned"),
    frames: () => having("data-distill-slides"),
    failed: () => element.find((el) => el.getAttribute("data-distill-status") === "error").length,
  };
}

describe("the wait", () => {
  test("only slides ask for the deck", async () => {
    const view = open({ mode: "dashboard" });
    await settle();
    expect([reads.length, view.ready]).toEqual([0, [0]]);
    view.show({ mode: "slides" });
    expect(reads).toHaveLength(1);
  });

  test("the server's frame stands until the deck is read, and onReady waits for it", async () => {
    const html = renderToString(
      <DistillRenderer document={documentOf([text("m")])} mode="slides" />,
    );
    expect(html).toContain('data-distill-slides="0" aria-busy="true"');
    const view = open();
    await settle();
    expect([view.frames(), view.planned(), view.ready]).toEqual([1, 0, []]);
    await answer(reads, 0);
    await settle();
    expect([view.frames(), view.planned(), view.ready]).toEqual([0, 1, [0]]);
    expect(view.told).toEqual([]);
  });

  test("the deck and Recharts are asked for together", () => {
    open({ document: documentOf([chart]) });
    expect([reads.length, chartReads.length]).toEqual([1, 1]);
  });

  test("onReady goes on waiting while the deck that arrived is planning", async () => {
    let plan = () => {};
    deck = function Planning({ hold }) {
      useEffect(() => hold.set(true), [hold]);
      plan = () => hold.set(false);
      return null;
    };
    const view = open();
    await answer(reads, 0);
    await settle();
    expect(view.ready).toEqual([]);
    act(() => plan());
    await settle();
    expect(view.ready).toEqual([0]);
  });

  test("the measuring ends with readyTimeout, not with the time the deck arrived", async () => {
    const before = performance.now();
    open({ readyTimeout: 1000 });
    const after = performance.now();
    await settle(150);
    await answer(reads, 0);
    expect(seen[0]!.end).toBeGreaterThanOrEqual(before + 1000);
    expect(seen[0]!.end).toBeLessThanOrEqual(after + 1000);
    expect(seen[0]!.at).toBeLessThan(seen[0]!.end);
  });

  test("StrictMode's second effect pass joins the running read", async () => {
    const view = open({}, (node) => <StrictMode>{node}</StrictMode>);
    expect(reads).toHaveLength(1);
    await answer(reads, 0);
    await settle();
    expect(view.ready).toEqual([0]);
  });
});

describe("a failure", () => {
  test("a fallback stands for the slides: one render error under the root's id, one error in onReady", async () => {
    const view = open();
    await failAttempt();
    await settle();
    expect([view.failed(), view.frames()]).toEqual([1, 0]);
    expect(view.told).toEqual(["render root"]);
    expect(view.ready).toEqual([1]);
    expect(reads).toHaveLength(2);
  });

  test("the automatic second read leaves no trace when it succeeds", async () => {
    const view = open();
    await act(async () => reads[0]!.refuse());
    await settle();
    expect([view.failed(), view.ready]).toEqual([0, []]);
    await answer(reads, 1);
    await settle();
    expect([view.planned(), view.told, view.ready]).toEqual([1, [], [0]]);
  });

  test("with Recharts failing too, before or after, it is still one error", async () => {
    for (const order of [
      [reads, chartReads],
      [chartReads, reads],
    ]) {
      reads.length = 0;
      chartReads.length = 0;
      Object.assign(
        deckPart,
        createLazyPart(
          "slides",
          readInto(reads, () => deck),
        ),
      );
      Object.assign(
        rechartsPart,
        createLazyPart(
          "chart drawing",
          readInto(chartReads, () => () => null),
        ),
      );
      const view = open({ document: documentOf([chart]) });
      for (const list of order) await failAttempt(list);
      await settle();
      expect(view.ready).toEqual([1]);
      expect(view.told).toEqual(["render root"]);
      for (const root of roots.splice(0)) act(() => root.unmount());
    }
  });

  test("with Recharts still being read, onReady does not wait for it", async () => {
    const view = open({ document: documentOf([chart]) });
    expect(chartReads).toHaveLength(1);
    await failAttempt(reads);
    await settle();
    expect(view.ready).toEqual([1]);
    expect(view.told).toEqual(["render root"]);
  });

  test("another document tries again, a filter does not", async () => {
    const filters = [{ id: "f", type: "search", bindings: [] }];
    const document = documentOf([text("m")], { filters });
    const view = open({ document, state: { switch: {}, sort: {}, filters: {} } });
    await failAttempt();
    await settle();
    view.show({ document, state: { switch: {}, sort: {}, filters: { f: "x" } } });
    await settle();
    expect(reads).toHaveLength(2);
    expect(view.failed()).toBe(1);
    view.show({ document: documentOf([text("m", "other")]) });
    expect(reads).toHaveLength(3);
    expect(view.failed()).toBe(0);
    await answer(reads, 2);
    await settle();
    expect(view.planned()).toBe(1);
    expect(view.ready.at(-1)).toBe(0);
  });

  test("leaving the slides and coming back tries again", async () => {
    const view = open();
    await failAttempt();
    await settle();
    view.show({ mode: "dashboard" });
    await settle();
    view.show({ mode: "slides" });
    expect(reads).toHaveLength(3);
    await answer(reads, 2);
    expect(view.planned()).toBe(1);
  });
});

describe("the print button", () => {
  test("tries again after a failure; when that fails too, no second error is told", async () => {
    const handle = createRef<DistillHandle>();
    const view = open({ ref: handle });
    await failAttempt();
    await settle();
    let printed: Promise<void> | undefined;
    await act(async () => {
      printed = handle.current!.print();
    });
    await settle();
    expect(reads).toHaveLength(3);
    await failAttempt();
    await settle(300);
    await act(async () => printed);
    expect(view.told).toEqual(["render root"]);
  });
});

describe("a read later than readyTimeout", () => {
  test("times out once, and the slides are drawn when it comes, without a second onReady", async () => {
    const view = open({ readyTimeout: 100 });
    await settle(250);
    expect(view.ready).toEqual([1]);
    const told = [...view.told];
    expect(told).toHaveLength(1);
    await answer(reads, 0);
    await settle();
    expect([view.planned(), view.ready, view.told]).toEqual([1, [1], told]);
  });

  test("a failure after the timeout stays one error and one onReady", async () => {
    const view = open({ readyTimeout: 100 });
    await settle(250);
    await failAttempt();
    await settle();
    expect(view.ready).toEqual([1]);
    expect(view.failed()).toBe(1);
    expect(view.told.filter((t) => t.startsWith("render"))).toEqual(["render root"]);
  });

  test("with Recharts late too, it is the slides that time out, once", async () => {
    const view = open({ document: documentOf([chart]), readyTimeout: 100 });
    await settle(250);
    expect(view.ready).toEqual([1]);
    expect(view.told).toHaveLength(1);
  });
});

describe("Ctrl+P", () => {
  const NOT_LOADED = getMessages("en").printNotLoaded;
  const print = async (event: "beforeprint" | "afterprint") => {
    await act(async () => {
      globalThis.dispatchEvent(new Event(event));
    });
    await settle();
  };

  test("before the deck is read, the paper says so, and the slides are drawn after the print", async () => {
    const view = open();
    await print("beforeprint");
    expect(view.element.textContent).toContain(NOT_LOADED);
    await print("afterprint");
    await answer(reads, 0);
    expect([view.planned(), reads.length]).toEqual([1, 1]);
  });

  test("after a failure it asks for nothing and tells no second error", async () => {
    const view = open();
    await failAttempt();
    await settle();
    await print("beforeprint");
    await print("afterprint");
    expect(reads).toHaveLength(2);
    expect(view.told).toEqual(["render root"]);
  });
});

describe("the real deck", () => {
  test("holds onReady under the one hold and plans, also when it arrives after the timeout", async () => {
    deck = SlidesDeck;
    const onTime = open();
    await answer(reads, 0);
    await settle(300);
    expect(onTime.ready).toEqual([0]);
    expect(onTime.told).toEqual([]);
    for (const root of roots.splice(0)) act(() => root.unmount());

    reads.length = 0;
    Object.assign(
      deckPart,
      createLazyPart(
        "slides",
        readInto(reads, () => deck),
      ),
    );
    const late = open({ readyTimeout: 100 });
    await settle(250);
    await answer(reads, 0);
    await settle(300);
    expect(late.ready).toEqual([1]);
    expect(
      late.element.find((el) => Number(el.getAttribute("data-distill-slides")) > 0),
    ).toHaveLength(1);
  });
});
