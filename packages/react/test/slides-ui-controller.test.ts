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
