/**
 * The v0.5 hook points (M5 C3): the new props reach their contexts, the shared slot wrappers, the
 * frozen event row and the "dataset unavailable" hook. Nothing is visible until the stage-1 tasks
 * use them.
 */
import { describe, expect, test } from "bun:test";
import { createElement, type ReactElement, type ReactNode, useContext } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import type { RenderContextValue } from "../src/internal/contracts.ts";
import { BlockClickContext, frozenRow, useBlockClick } from "../src/renderer/block-click.ts";
import { RenderContext } from "../src/renderer/context.ts";
import { datasetUnavailable, UrlAccessContext } from "../src/renderer/dataset-unavailable.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import { InternalsContext, type RendererInternals } from "../src/renderer/internals.ts";
import { defineBlock } from "../src/renderer/registry-core.ts";
import {
  BlockEmptySlot,
  BlockErrorSlot,
  BlockHeaderSlot,
  BlockLoadingSlot,
  reportSlotError,
  SlotsContext,
} from "../src/renderer/slots.tsx";
import type {
  BlockErrorSlotProps,
  BlockHeaderSlotProps,
  BlockStateSlotProps,
  DistillErrorEvent,
  DistillRendererProps,
  DistillSlots,
  RendererDiagnostic,
} from "../src/types.ts";

const html = (element: ReactElement) => renderToStaticMarkup(element);

const Header = ({ children }: BlockHeaderSlotProps) => <h6>custom header {children}</h6>;
const State = ({ children }: BlockStateSlotProps) => <div>custom state {children}</div>;
const Failed = ({ children }: BlockErrorSlotProps) => <div>custom error {children}</div>;

const slots: DistillSlots = {
  blockHeader: Header,
  blockLoading: State,
  blockEmpty: State,
  blockError: Failed,
};

const block = { id: "b1", type: "table", title: "Orders", description: "  " };

function inRenderer(
  node: ReactNode,
  options: { slots?: DistillSlots | undefined; target?: "screen" | "print" | undefined } = {},
) {
  const ctx = {
    mode: "report",
    target: options.target ?? "screen",
    tier: "wide",
    emit() {},
    report() {},
  } as unknown as RenderContextValue;
  const internals = {
    documentVersion: 1,
    claimRenderEvent: () => true,
  } as unknown as RendererInternals;
  return html(
    <RenderContext.Provider value={ctx}>
      <InternalsContext.Provider value={internals}>
        <SlotsContext.Provider value={options.slots}>{node}</SlotsContext.Provider>
      </InternalsContext.Provider>
    </RenderContext.Provider>,
  );
}

const wrappers = (
  <>
    <BlockHeaderSlot block={block} headingLevel={3}>
      <i>head</i>
    </BlockHeaderSlot>
    <BlockLoadingSlot block={block}>
      <i>loading</i>
    </BlockLoadingSlot>
    <BlockEmptySlot block={block}>
      <i>empty</i>
    </BlockEmptySlot>
    <BlockErrorSlot block={block}>
      <i>error</i>
    </BlockErrorSlot>
  </>
);
const DEFAULTS = "<i>head</i><i>loading</i><i>empty</i><i>error</i>";

describe("slot wrappers", () => {
  test("without slots they are the default content only, inside or outside a renderer", () => {
    expect(inRenderer(wrappers)).toBe(DEFAULTS);
    expect(inRenderer(wrappers, { slots: {} })).toBe(DEFAULTS);
    expect(html(wrappers)).toBe(DEFAULTS);
  });

  test("a slot receives the default content as children", () => {
    expect(inRenderer(wrappers, { slots })).toBe(
      "<h6>custom header <i>head</i></h6><div>custom state <i>loading</i></div>" +
        "<div>custom state <i>empty</i></div><div>custom error <i>error</i></div>",
    );
  });

  test("the loading slot is not used in a print tree", () => {
    const out = inRenderer(wrappers, { slots, target: "print" });
    expect(out).toContain("<i>loading</i><div>custom state <i>empty</i></div>");
  });

  test("a slot gets the block information; a blank description is absent", () => {
    let header: BlockHeaderSlotProps | undefined;
    let failed: BlockErrorSlotProps | undefined;
    const retry = () => {};
    inRenderer(
      <>
        <BlockHeaderSlot block={block} headingLevel={3}>
          x
        </BlockHeaderSlot>
        <BlockErrorSlot block={block} retry={retry}>
          y
        </BlockErrorSlot>
      </>,
      {
        slots: {
          blockHeader: (p) => ((header = p), null),
          blockError: (p) => ((failed = p), null),
        },
      },
    );
    const info = {
      id: "b1",
      type: "table",
      title: "Orders",
      mode: "report" as const,
      target: "screen" as const,
      tier: "wide" as const,
    };
    expect(header).toStrictEqual({ ...info, headingLevel: 3, children: "x" });
    expect(failed).toStrictEqual({ ...info, retry, children: "y" });
  });

  test("a throwing slot is reported as a render error and as slot_error, once", () => {
    const events: DistillErrorEvent[] = [];
    const diagnostics: RendererDiagnostic[] = [];
    const claimed = new Set<string>();
    const error = new Error("boom");
    const report = () =>
      reportSlotError({
        slot: "blockEmpty",
        blockId: "b1",
        error,
        documentVersion: 1,
        claimRenderEvent: (version, key) => {
          const id = [version, key].join(":");
          if (claimed.has(id)) return false;
          claimed.add(id);
          return true;
        },
        emit: (e) => events.push(e),
        report: (d) => diagnostics.push(d),
      });
    report();
    report();
    expect(events).toEqual([{ kind: "render", blockId: "b1", error }]);
    expect(diagnostics[0]).toMatchObject({
      code: "slot_error",
      severity: "warning",
      blockId: "b1",
      path: ["slots", "blockEmpty", "b1"],
    });
  });
});

describe("block click", () => {
  function Probe({ seen }: { seen: unknown[] }) {
    seen.push(useBlockClick());
    return null;
  }
  const handler = () => {};
  const read = (value: typeof handler | undefined, target: "screen" | "print") => {
    const seen: unknown[] = [];
    inRenderer(
      <BlockClickContext.Provider value={value}>
        <Probe seen={seen} />
      </BlockClickContext.Provider>,
      { target },
    );
    return seen[0];
  };

  test("a handler exists only on screen and only when the host gave one", () => {
    expect(read(handler, "screen")).toBe(handler);
    expect(read(handler, "print")).toBeUndefined();
    expect(read(undefined, "screen")).toBeUndefined();
  });

  test("frozenRow is a frozen plain copy that keeps a __proto__ column", () => {
    const row = JSON.parse('{"__proto__": "p", "name": "a", "n": null}');
    const copy = frozenRow(row);
    expect(copy).not.toBe(row);
    expect(Object.isFrozen(copy)).toBe(true);
    expect(Object.isFrozen(row)).toBe(false);
    expect(Object.getPrototypeOf(copy)).toBe(Object.prototype);
    expect(Object.keys(copy)).toEqual(["__proto__", "name", "n"]);
    expect(Object.getOwnPropertyDescriptor(copy, "__proto__")?.value).toBe("p");
  });
});

describe("the renderer passes the props on", () => {
  const seen: { slots?: unknown; click?: unknown; access?: unknown } = {};
  function Probe() {
    Object.assign(seen, {
      slots: useContext(SlotsContext),
      click: useContext(BlockClickContext),
      access: useContext(UrlAccessContext),
    });
    return <b>probe</b>;
  }
  const blocks = [defineBlock({ name: "probe", props: z.object({}), component: Probe })];
  const document = {
    version: "1",
    meta: { title: "t" },
    root: {
      id: "root",
      type: "grid",
      children: [{ id: "p", type: "custom", name: "probe", props: {} }],
    },
  };
  const render = (props: Partial<DistillRendererProps> = {}) =>
    html(createElement(DistillRenderer, { document, blocks, ...props }));
  const all: Partial<DistillRendererProps> = {
    slots,
    onBlockClick: () => {},
    initialData: [],
    urlHandler: async () => ({ rows: [] }),
    allowedUrls: ["https://example.com/data/"],
  };

  test("without them the contexts are empty", () => {
    expect(render()).toContain("probe");
    expect(seen).toEqual({
      slots: undefined,
      click: undefined,
      access: { hasHandler: false, allowedUrls: [] },
    });
  });

  test("with them the contexts carry them and the output is the same", () => {
    const without = render();
    expect(render(all)).toBe(without);
    expect(seen.slots).toEqual(slots);
    expect(typeof seen.click).toBe("function");
    expect(seen.access).toEqual({
      hasHandler: true,
      allowedUrls: ["https://example.com/data/"],
    });
  });
});

describe("dataset unavailable", () => {
  test("a block whose dataset is not a url one is never unavailable", () => {
    expect(
      datasetUnavailable({
        document: { datasets: {} } as never,
        block: { id: "b1", type: "table", dataset: "d" } as never,
        access: { hasHandler: false, allowedUrls: [] },
        messages: {} as never,
      }),
    ).toBeUndefined();
  });
});
