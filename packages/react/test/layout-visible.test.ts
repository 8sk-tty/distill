import { describe, expect, test } from "bun:test";
import { visibleNodes } from "../src/layout/index.ts";
import { invalidNode, okNode } from "./layout-helpers.ts";

describe("visibleNodes (R3)", () => {
  const all = okNode("all");
  const dash = okNode("dash", { visibility: ["dashboard"] });
  const rep = okNode("rep", { visibility: ["report"] });
  const both = okNode("both", { visibility: ["dashboard", "report"] });
  const none = okNode("none", { visibility: [] });
  const bad = invalidNode("root.children[5]", { id: "bad" });
  const nodes = [all, dash, rep, both, none, bad];

  test("dashboard keeps unrestricted + dashboard-visible blocks, and invalid nodes", () => {
    expect(visibleNodes(nodes, "dashboard")).toEqual([all, dash, both, bad]);
  });
  test("report keeps unrestricted + report-visible blocks, and invalid nodes", () => {
    expect(visibleNodes(nodes, "report")).toEqual([all, rep, both, bad]);
  });
  test("an empty visibility list hides the block in every mode", () => {
    expect(visibleNodes([none], "dashboard")).toEqual([]);
    expect(visibleNodes([none], "report")).toEqual([]);
  });
  test("keeps the order and does not mutate the input", () => {
    const input = [rep, dash, all];
    const out = visibleNodes(input, "dashboard");
    expect(out).toEqual([dash, all]);
    expect(input).toEqual([rep, dash, all]);
    expect(out).not.toBe(input);
  });
  test("empty input", () => {
    expect(visibleNodes([], "report")).toEqual([]);
  });
});
