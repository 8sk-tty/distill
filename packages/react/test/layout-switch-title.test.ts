import { describe, expect, test } from "bun:test";
import { candidateShowsOwnTitle, switchLabel } from "../src/containers/switch-logic.ts";
import { invalidNode, okNode } from "./layout-helpers.ts";

describe("switchLabel (the aria-label of the tabs / select)", () => {
  test("prefers the props label, then the title, then the id; blank values never win", () => {
    expect(switchLabel("Region", "Title", "id")).toBe("Region");
    expect(switchLabel(undefined, "Title", "id")).toBe("Title");
    expect(switchLabel(undefined, undefined, "id")).toBe("id");
  });
  test("an empty or whitespace-only label / title is not a name", () => {
    expect(switchLabel("", "Title", "id")).toBe("Title");
    expect(switchLabel("  ", "Title", "id")).toBe("Title");
    expect(switchLabel("", "", "id")).toBe("id");
    expect(switchLabel(" ", "\t", "id")).toBe("id");
    expect(switchLabel(undefined, "   ", "id")).toBe("id");
  });
});

describe("candidateShowsOwnTitle (no duplicate heading in printAs all)", () => {
  test("a titled leaf block renders its title in its own Card", () => {
    for (const type of ["kpi_grid", "chart", "table", "insight", "markdown"]) {
      expect(candidateShowsOwnTitle(okNode("x", { type, title: "T" }))).toBe(true);
    }
  });
  test("a titled callout renders its title itself, so the switch adds no heading", () => {
    expect(candidateShowsOwnTitle(okNode("x", { type: "callout", title: "T" }))).toBe(true);
  });
  test("untitled candidates show no title of their own", () => {
    expect(candidateShowsOwnTitle(okNode("x", { type: "chart" }))).toBe(false);
  });
  test("containers (grid / switch) and custom blocks do not render the title: the switch adds the heading", () => {
    expect(candidateShowsOwnTitle(okNode("g", { type: "grid", title: "Q3" }))).toBe(false);
    expect(candidateShowsOwnTitle(okNode("s", { type: "switch", title: "S" }))).toBe(false);
    expect(candidateShowsOwnTitle(okNode("c", { type: "custom", title: "C" }))).toBe(false);
  });
  test("an invalid node shows its title in the fallback", () => {
    expect(candidateShowsOwnTitle(invalidNode("p", { id: "x", title: "T" }))).toBe(true);
    expect(candidateShowsOwnTitle(invalidNode("p", { id: "x" }))).toBe(false);
  });
  test("a titled repeat shows its own title, an untitled one does not", () => {
    expect(candidateShowsOwnTitle(okNode("x", { type: "repeat", title: "T" }))).toBe(true);
    expect(candidateShowsOwnTitle(okNode("x", { type: "repeat" }))).toBe(false);
  });
});
