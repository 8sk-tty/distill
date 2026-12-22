import { describe, expect, test } from "bun:test";
import { parseDocument } from "@8sk-tty/distill-schema";
import { openSectionPath } from "../src/containers/section-jump.ts";
import { currentSlide } from "../src/renderer/slides-controller.ts";
import { buildGenerationKey } from "../src/renderer/stability.ts";

describe("state.slide", () => {
  test("anything but a non-negative integer is 0", () => {
    for (const bad of [undefined, -1, 1.5, Number.NaN, Infinity]) expect(currentSlide(bad)).toBe(0);
    expect(currentSlide(3)).toBe(3);
  });

  test("changes the generation key only for slides on screen", () => {
    const key = (mode: string, target: string, slide: number) =>
      buildGenerationKey({ version: 1, mode, target, state: { switch: {}, sort: {}, slide } });
    expect(key("slides", "screen", 1)).not.toBe(key("slides", "screen", 2));
    expect(key("slides", "print", 1)).toBe(key("slides", "print", 2));
    expect(key("report", "screen", 1)).toBe(key("report", "screen", 2));
    expect(key("dashboard", "screen", 1)).toBe(key("dashboard", "screen", 2));
  });
});

test("openSectionPath opens the sections around the target, then the target", () => {
  const section = (id: string, children: unknown[]) => ({
    id,
    type: "section",
    title: id,
    props: { collapsible: true },
    children,
  });
  const document = parseDocument({
    version: "1",
    meta: { title: "t" },
    root: { id: "root", type: "grid", children: [section("outer", [section("inner", [])])] },
  });
  const opened: string[] = [];
  openSectionPath({ document, setOpenSection: (id) => opened.push(id) }, "inner");
  expect(opened).toEqual(["outer", "inner"]);
});
