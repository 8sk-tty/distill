import { describe, expect, test } from "bun:test";
import { Insight, InsightView } from "../src/blocks/insight/index.tsx";
import { makeProps, render } from "./blocks-simple-helpers.tsx";

const full = {
  summary: "Sales landed +12.4% MoM.",
  highlights: [{ text: "MRR hit a record" }, { text: "Churn improved" }],
  concerns: [{ text: "CPA rose 15%" }],
};

const insight = (props: Record<string, unknown>, options?: Parameters<typeof makeProps>[1]) =>
  render(<Insight {...makeProps(props as never, options)} />);
const count = (haystack: string, needle: RegExp) => haystack.match(needle)?.length ?? 0;

describe("insight block", () => {
  test("dashboard on screen: collapsed to one line behind a real button with aria-expanded", () => {
    const out = insight(full, { mode: "dashboard", target: "screen" });
    expect(out).toContain(full.summary);
    expect(out).toMatch(/<button[^>]*type="button"/);
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain("ds:truncate");
    expect(out).toContain("ds:min-h-11");
    // the lists are not rendered while collapsed
    expect(out).not.toContain("<ul");
    expect(out).not.toContain("MRR hit a record");
  });

  test("the button controls an element that exists in the markup", () => {
    const out = insight(full, { mode: "dashboard" });
    const id = out.match(/aria-controls="([^"]+)"/)?.[1];
    expect(id).toBeDefined();
    expect(out).toContain(`id="${id}"`);
  });

  test("expanded: the summary is no longer truncated and both lists are shown", () => {
    const out = render(<InsightView {...makeProps(full)} expanded onToggle={() => {}} />);
    expect(out).toContain('aria-expanded="true"');
    expect(out).not.toContain("ds:truncate");
    expect(out).toContain("MRR hit a record");
    expect(out).toContain("CPA rose 15%");
  });

  test("report: full structure — summary, then highlights list, then concerns list; no button", () => {
    const out = insight(full, { mode: "report", target: "screen" });
    expect(out).not.toContain("<button");
    expect(out).not.toContain("aria-expanded");
    expect(out).not.toContain("ds:truncate");
    expect(count(out, /<ul/g)).toBe(2);
    expect(count(out, /<li/g)).toBe(3);
    const order = [full.summary, "MRR hit a record", "Churn improved", "CPA rose 15%"].map((t) =>
      out.indexOf(t),
    );
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  test("print is always the full structure, even in dashboard mode", () => {
    const out = insight(full, { mode: "dashboard", target: "print", tier: "print" });
    expect(out).not.toContain("<button");
    expect(count(out, /<ul/g)).toBe(2);
  });

  test("highlights and concerns differ by structure: separate lists with their own markers", () => {
    const out = insight(full, { mode: "report" });
    expect(out).toContain('data-distill-insight-list="highlights"');
    expect(out).toContain('data-distill-insight-list="concerns"');
    // decorative markers are hidden from assistive tech
    expect(count(out, /<span aria-hidden="true"[^>]*>(?!<)/g)).toBeGreaterThanOrEqual(3);
  });

  test("every list carries an explicit list role", () => {
    const out = insight(full, { mode: "report" });
    expect(count(out, /<ul role="list"/g)).toBe(2);
    expect(count(out, /<ul(?![^>]*role="list")/g)).toBe(0);
  });

  test("lists that are null, absent or empty are omitted", () => {
    for (const props of [
      { summary: "S" },
      { summary: "S", highlights: null, concerns: null },
      { summary: "S", highlights: [], concerns: [] },
    ]) {
      const out = insight(props, { mode: "report" });
      expect(out).not.toContain("<ul");
      expect(out).toContain("S");
    }
    const onlyConcerns = insight(
      { summary: "S", highlights: null, concerns: [{ text: "C" }] },
      { mode: "report" },
    );
    expect(count(onlyConcerns, /<ul/g)).toBe(1);
    expect(onlyConcerns).toContain('data-distill-insight-list="concerns"');
  });

  test("a summary-only insight keeps the button in dashboard (a long summary is truncated to one line)", () => {
    const out = insight({ summary: "Only a summary" }, { mode: "dashboard" });
    expect(out).toContain("Only a summary");
    expect(out).toContain('aria-expanded="false"');
  });

  test("text is plain text: markup in it is escaped, never an element", () => {
    const out = insight(
      {
        summary: "<script>alert(1)</script>",
        highlights: [{ text: '<img src=x onerror="a()">' }],
        concerns: null,
      },
      { mode: "report" },
    );
    expect(out).not.toMatch(/<script/i);
    expect(out).not.toMatch(/<img/i);
    expect(out).toContain("&lt;script&gt;");
  });

  test("the whole block, title included, sits inside one break-inside-avoid root", () => {
    const out = insight(full, { title: "Summary", mode: "report", target: "print", tier: "print" });
    expect(out.startsWith('<div class="ds:break-inside-avoid"')).toBe(true);
    expect(out.indexOf("ds:break-inside-avoid")).toBeLessThan(out.indexOf("Summary"));
  });

  test("shows the block title and description through the card", () => {
    const out = insight(full, { title: "Summary", description: "By AI" });
    expect(out).toContain("Summary");
    expect(out).toContain("By AI");
  });

  test("each list is named by messages (not by colour or marker alone)", () => {
    const out = render(<InsightView {...makeProps(full, { mode: "report" })} />);
    expect(out).toMatch(
      /<ul[^>]*data-distill-insight-list="highlights"[^>]*aria-label="Highlights"|<ul[^>]*aria-label="Highlights"[^>]*data-distill-insight-list="highlights"/,
    );
    expect(out).toMatch(
      /<ul[^>]*data-distill-insight-list="concerns"[^>]*aria-label="Concerns"|<ul[^>]*aria-label="Concerns"[^>]*data-distill-insight-list="concerns"/,
    );
  });

  test("the toggle keeps the summary in its name and adds a screen-reader action word from messages", () => {
    const collapsed = insight(full, { mode: "dashboard", target: "screen" });
    expect(collapsed).not.toMatch(/<button[^>]*aria-label/);
    expect(collapsed).toContain('<span class="ds:sr-only">Show details</span>');
    const expanded = render(<InsightView {...makeProps(full)} expanded onToggle={() => {}} />);
    expect(expanded).toContain('<span class="ds:sr-only">Hide details</span>');
  });

  test("a whitespace-only description renders no description element", () => {
    const out = insight(full, { mode: "report", description: "  " });
    expect(out).not.toContain("<header");
  });

  test("exposes the settled status on its root", () => {
    expect(insight(full)).toContain('data-distill-settled="success"');
  });

  test("handles every mode and target without throwing", () => {
    for (const mode of ["dashboard", "report"] as const)
      for (const target of ["screen", "print"] as const)
        expect(() => insight(full, { mode, target })).not.toThrow();
  });
});
