import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  useSlidesController,
  type SlidesController,
  type SlidesControllerArgs,
} from "../src/renderer/slides-controller.ts";

/** The controller as the first render gives it: its methods work without a DOM. */
function controllerOf(args: Partial<SlidesControllerArgs> = {}) {
  const sent: number[] = [];
  let found: SlidesController | undefined;
  const Probe = () => {
    found = useSlidesController({
      enabled: true,
      rootRef: { current: null },
      slide: 0,
      setSlide: (index) => sent.push(index),
      ...args,
    });
    return null;
  };
  renderToStaticMarkup(createElement(Probe));
  found!.setSlideCount(5);
  return { controller: found!, sent };
}

describe("goToSlide", () => {
  test("ignores anything that is not an integer", () => {
    const { controller, sent } = controllerOf();
    controller.goToSlide(Number.NaN);
    controller.goToSlide(1.5);
    controller.goToSlide(Number.POSITIVE_INFINITY);
    expect(sent).toEqual([]);
  });

  test("does nothing outside slides mode", () => {
    const { controller, sent } = controllerOf({ enabled: false });
    controller.goToSlide(3);
    expect(sent).toEqual([]);
  });

  test("passes every move on, also one back to the slide last drawn", () => {
    const { controller, sent } = controllerOf();
    controller.goToSlide(3);
    controller.goToSlide(0);
    controller.goToSlide(9);
    expect(sent).toEqual([3, 0, 4]);
  });
});

// In a shadow root the document names only the host: focus and fullscreen are read from the root's own.
describe("inside a shadow root", () => {
  const host = {};
  const globals = globalThis as { document?: unknown };

  async function withDocument(run: () => unknown): Promise<number> {
    const before = globals.document;
    let exits = 0;
    globals.document = {
      activeElement: host,
      fullscreenElement: host,
      exitFullscreen: async () => void (exits += 1),
    };
    try {
      await run();
    } finally {
      globals.document = before;
    }
    return exits;
  }

  test("a move takes the focus from something of the slide to the stage", async () => {
    const link = {};
    let focused = 0;
    const stage = {
      getRootNode: () => ({ activeElement: link }),
      contains: (node: unknown) => node === link,
      focus: () => void (focused += 1),
    };
    const rootRef = { current: { querySelector: () => stage } as unknown as HTMLElement };
    const { controller } = controllerOf({ rootRef });
    await withDocument(() => controller.goToSlide(1));
    expect(focused).toBe(1);
  });

  test("stopping leaves the fullscreen it started", async () => {
    const root: Record<string, unknown> = { requestFullscreen: async () => {} };
    root.getRootNode = () => ({ activeElement: null, fullscreenElement: root });
    const rootRef = { current: root as unknown as HTMLElement };
    const { controller } = controllerOf({ rootRef });
    const exits = await withDocument(async () => {
      await controller.startPresenting();
      controller.stopPresenting();
    });
    expect(exits).toBe(1);
  });
});
