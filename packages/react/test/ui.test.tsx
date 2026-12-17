import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { FallbackKind } from "../src/internal/contracts.ts";
import {
  Badge,
  Banner,
  Card,
  Fallback,
  Select,
  Skeleton,
  Tabs,
  UiMessagesProvider,
} from "../src/ui/index.tsx";

const html = (node: React.ReactElement) => renderToStaticMarkup(node);
const noop = () => {};

describe("Card", () => {
  test("is a section labelled by its heading when a title is given", () => {
    const out = html(
      <Card title="Revenue" description="Last 30 days" footer={<span>他 3 件</span>}>
        body
      </Card>,
    );
    expect(out).toMatch(/<section [^>]*aria-labelledby="([^"]+)"/);
    const id = /aria-labelledby="([^"]+)"/.exec(out)?.[1];
    expect(out).toContain(`<h3 id="${id}"`);
    expect(out).toContain("Revenue");
    expect(out).toContain("Last 30 days");
    expect(out).toContain("<footer");
    expect(out).toContain("他 3 件");
  });
  test("without a title there is no aria-labelledby and no heading; without footer no footer element", () => {
    const out = html(<Card>body</Card>);
    expect(out).not.toContain("aria-labelledby");
    expect(out).not.toContain("<h3");
    expect(out).not.toContain("<footer");
  });
});

describe("Card with empty strings", () => {
  test("an empty title or description counts as absent (no empty h3 / p, no aria-labelledby)", () => {
    const out = html(
      <Card title="" description="">
        body
      </Card>,
    );
    expect(out).not.toContain("<h3");
    expect(out).not.toContain("<header");
    expect(out).not.toContain("<p");
    expect(out).not.toContain("aria-labelledby");
    const onlyDescription = html(
      <Card title="" description="d">
        body
      </Card>,
    );
    expect(onlyDescription).not.toContain("<h3");
    expect(onlyDescription).not.toContain("aria-labelledby");
    expect(onlyDescription).toContain(">d</p>");
    const onlyTitle = html(
      <Card title="T" description="">
        body
      </Card>,
    );
    expect(onlyTitle).toContain("<h3");
    expect(onlyTitle).not.toContain("<p");
  });
});

describe("Card with a whitespace-only title", () => {
  test("it counts as absent, like the switch's hasText (no blank h3, no aria-labelledby)", () => {
    for (const title of [" ", "   ", "\t", "\n ", "　"]) {
      const out = html(<Card title={title}>body</Card>);
      expect(out, JSON.stringify(title)).not.toContain("<h3");
      expect(out).not.toContain("aria-labelledby");
    }
    const withDescription = html(
      <Card title="  " description="d">
        body
      </Card>,
    );
    expect(withDescription).not.toContain("<h3");
    expect(withDescription).toContain(">d</p>");
  });
  test("a title with text is kept as given", () => {
    expect(html(<Card title=" T ">body</Card>)).toContain("<h3");
  });
});

describe("Card with a whitespace-only description", () => {
  test("it counts as absent, like an empty one: no blank <p>, and the header is not marked as described", () => {
    for (const description of [" ", "   ", "\t", "\n ", "\u3000"]) {
      const withTitle = html(
        <Card title="T" description={description}>
          body
        </Card>,
      );
      expect(withTitle, JSON.stringify(description)).not.toContain("<p");
      expect(withTitle).toContain('data-ds-block-title=""');
      expect(withTitle).not.toContain("described");
      const alone = html(<Card description={description}>body</Card>);
      expect(alone, JSON.stringify(description)).not.toContain("<header");
    }
  });
  test("a description with text is kept as given, and marks the header as described", () => {
    const out = html(
      <Card title="T" description=" d ">
        body
      </Card>,
    );
    expect(out).toContain("> d </p>");
    expect(out).toContain('data-ds-block-title="described"');
  });
});

describe("Badge", () => {
  test("keeps the children visible and exposes the tone", () => {
    for (const tone of ["positive", "negative", "neutral"] as const) {
      const out = html(<Badge tone={tone}>+12%</Badge>);
      expect(out).toContain(`data-tone="${tone}"`);
      expect(out).toContain("+12%");
      expect(out).toContain('aria-hidden="true"'); // the glyph is decorative
    }
  });
  test("each tone has its own glyph (not colour alone)", () => {
    const glyph = (tone: "positive" | "negative" | "neutral") =>
      /<svg.*<\/svg>/.exec(html(<Badge tone={tone}>x</Badge>))?.[0];
    expect(new Set([glyph("positive"), glyph("negative"), glyph("neutral")]).size).toBe(3);
  });
});

describe("Skeleton", () => {
  test("is hidden from assistive tech", () => {
    expect(html(<Skeleton />)).toContain('aria-hidden="true"');
    expect(html(<Skeleton lines={2} />)).toContain('aria-hidden="true"');
  });
  test("height: numbers are px, strings pass through, default 80", () => {
    expect(html(<Skeleton />)).toContain("height:80px");
    expect(html(<Skeleton height={120} />)).toContain("height:120px");
    expect(html(<Skeleton height="10rem" />)).toContain("height:10rem");
  });
  test("lines renders that many bars", () => {
    for (const n of [1, 3, 5]) {
      const out = html(<Skeleton lines={n} />);
      expect(out).toContain(`data-skeleton-lines="${n}"`);
      expect(out.match(/ds:h-4/g)?.length).toBe(n);
    }
  });
  test("animation is motion-safe only", () => {
    expect(html(<Skeleton />)).toContain("ds:motion-safe:animate-pulse");
  });
});

describe("Fallback", () => {
  const kinds: FallbackKind[] = [
    "invalid",
    "unsupported",
    "missing-resolver",
    "data-error",
    "render-error",
  ];
  test("exposes the kind, message, optional title and block id", () => {
    for (const kind of kinds) {
      const out = html(
        <Fallback kind={kind} title="Sales" message="Could not be shown" blockId="b1" />,
      );
      expect(out).toContain(`data-fallback="${kind}"`);
      expect(out).toContain('data-block-id="b1"');
      expect(out).toContain("<strong");
      expect(out).toContain("Sales");
      expect(out).toContain("Could not be shown");
    }
  });
  test("an empty title counts as absent (no empty <strong>)", () => {
    const out = html(<Fallback kind="invalid" title="" message="m" />);
    expect(out).not.toContain("<strong");
    expect(out).toContain(">m<");
  });
  test("no title element and no data-block-id when not given", () => {
    const out = html(<Fallback kind="invalid" message="m" />);
    expect(out).not.toContain("<strong");
    expect(out).not.toContain("data-block-id");
  });
  test("role: alert for runtime failures, note for document problems", () => {
    for (const kind of ["data-error", "render-error"] as const)
      expect(html(<Fallback kind={kind} message="m" />)).toContain('role="alert"');
    for (const kind of ["invalid", "unsupported", "missing-resolver"] as const)
      expect(html(<Fallback kind={kind} message="m" />)).toContain('role="note"');
  });
  test("retry button only with onRetry, and it is at least 44px", () => {
    expect(html(<Fallback kind="data-error" message="m" />)).not.toContain("<button");
    const out = html(<Fallback kind="data-error" message="m" onRetry={noop} />);
    expect(out).toContain('<button type="button"');
    expect(out).toContain("ds:min-h-[44px]");
    expect(out).toContain("ds:min-w-[44px]");
    expect(out).toContain(">Retry<");
  });
  test("the retry label comes from UiMessagesProvider", () => {
    const out = html(
      <UiMessagesProvider value={{ retry: "再試行" }}>
        <Fallback kind="data-error" message="m" onRetry={noop} />
      </UiMessagesProvider>,
    );
    expect(out).toContain(">再試行<");
  });
  test("every kind has its own glyph and border style (not colour alone)", () => {
    const glyphs = new Set(
      kinds.map((kind) => /<svg.*?<\/svg>/.exec(html(<Fallback kind={kind} message="m" />))?.[0]),
    );
    expect(glyphs.size).toBe(kinds.length);
    const borders = new Set(
      kinds.map(
        (kind) =>
          /ds:border-(dashed|dotted|solid|double)/.exec(
            html(<Fallback kind={kind} message="m" />),
          )?.[1],
      ),
    );
    expect(borders.size).toBe(4); // missing-resolver shares dashed with invalid, but not the colour or glyph
  });
});

describe("Banner", () => {
  test("info is a status, warning is an alert; tone is exposed", () => {
    expect(html(<Banner tone="info">hello</Banner>)).toContain('role="status"');
    expect(html(<Banner tone="info">hello</Banner>)).toContain('data-tone="info"');
    expect(html(<Banner tone="warning">careful</Banner>)).toContain('role="alert"');
    expect(html(<Banner tone="warning">careful</Banner>)).toContain("careful");
  });
});

const items = [
  { id: "a", label: "Alpha" },
  { id: "b", label: "Beta" },
  { id: "c d", label: "Gamma" },
] as const;

describe("Tabs", () => {
  const out = html(<Tabs id="sw" label="View" items={items} value="b" onChange={noop} />);
  test("tablist with an accessible name", () => {
    expect(out).toContain('role="tablist"');
    expect(out).toContain('aria-label="View"');
    expect(out).toContain('id="sw"');
  });
  test("one tab per item, aria-selected follows value", () => {
    expect(out.match(/role="tab"/g)?.length).toBe(3);
    expect(out).toMatch(/id="sw_tab_a"[^>]*aria-selected="false"/);
    expect(out).toMatch(/id="sw_tab_b"[^>]*aria-selected="true"/);
  });
  test("roving tabindex: only the selected tab is a tab stop", () => {
    expect(out).toMatch(/id="sw_tab_a"[^>]*tabindex="-1"/);
    expect(out).toMatch(/id="sw_tab_b"[^>]*tabindex="0"/);
    expect(out).toMatch(/id="sw_tab_c%20d"[^>]*tabindex="-1"/);
  });
  test("only the selected tab has aria-controls, pointing at the `${id}_panel_<itemId>` panel", () => {
    expect(out.match(/aria-controls=/g)?.length).toBe(1);
    expect(out).toMatch(/id="sw_tab_b"[^>]*aria-controls="sw_panel_b"/);
    expect(out).not.toContain('aria-controls="sw_panel_a"');
    expect(out).not.toContain('aria-controls="sw_panel_c%20d"');
    const spaced = html(<Tabs id="sw" label="View" items={items} value="c d" onChange={noop} />);
    expect(spaced).toContain('aria-controls="sw_panel_c%20d"');
  });
  test("without id the tab ids come from useId and aria-controls is omitted (no dangling idref)", () => {
    const o = html(<Tabs label="View" items={items} value="a" onChange={noop} />);
    const base = /<div id="([^"]+)" role="tablist"/.exec(o)?.[1];
    expect(base).toBeTruthy();
    expect(o).toContain(`id="${base}_tab_a"`);
    expect(o).not.toContain("aria-controls");
  });
  test("a raw block id with spaces yields whitespace-free ids; '' counts as absent", () => {
    const o = html(
      <Tabs id="sales overview" label="View" items={items} value="a" onChange={noop} />,
    );
    expect(o).toContain('id="sales%20overview"');
    expect(o).toContain('id="sales%20overview_tab_a"');
    expect(o).toContain('aria-controls="sales%20overview_panel_a"');
    for (const [, v] of o.matchAll(/(?:id|aria-controls)="([^"]*)"/g)) expect(v).not.toMatch(/\s/);
    const empty = html(<Tabs id="" label="View" items={items} value="a" onChange={noop} />);
    expect(empty).not.toContain('id=""');
    expect(empty).not.toContain("aria-controls");
    expect(empty).toMatch(/<div id="[^"]+" role="tablist"/);
  });
  test("a value that matches no item leaves the first tab reachable", () => {
    const o = html(<Tabs id="sw" label="View" items={items} value="zzz" onChange={noop} />);
    expect(o).toMatch(/id="sw_tab_a"[^>]*tabindex="0"/);
    expect(o.match(/tabindex="0"/g)?.length).toBe(1);
  });
  test("each tab is at least 44px", () => {
    expect(out.match(/ds:min-h-\[44px\]/g)?.length).toBe(3);
    expect(out.match(/ds:min-w-\[44px\]/g)?.length).toBe(3);
  });
});

describe("Select", () => {
  const out = html(<Select label="View" items={items} value="b" onChange={noop} />);
  test("native select named by aria-label, value controlled", () => {
    expect(out).toContain("<select");
    expect(out).toContain('aria-label="View"');
    expect(out).toMatch(/<option value="b" selected/);
    expect(out.match(/<option /g)?.length).toBe(3);
  });
  test("at least 44px high and the chevron is decorative", () => {
    expect(out).toContain("ds:min-h-[44px]");
    expect(out).toMatch(/<span aria-hidden="true"[^>]*><svg/);
  });
});
