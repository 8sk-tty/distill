// The image block (m3.md §3.6): what is drawn, what is blocked, the attributes of the <img>, the
// stand-in for a picture that is blocked or fails, and the diagnostic path. Server render only; whether a
// picture really loads, settles and decodes is checked in Playwright (e2e/tests/parts.spec.ts).
import type { BlockNode } from "@8sk-tty/distill-schema";
import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { blockFieldPath } from "../src/blocks/diagnostic-path.ts";
import {
  forgetFailure,
  Image,
  ImageView,
  needsDecode,
  outcomeToReport,
  statusOnFailure,
} from "../src/blocks/image/index.tsx";
import { messages } from "../src/i18n/index.ts";
import type { RenderContextValue } from "../src/internal/contracts.ts";
import { RenderContext } from "../src/renderer/context.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import { makeProps } from "./blocks-simple-helpers.tsx";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
type Props = Parameters<typeof Image>[0]["block"]["props"];

const ok = (id: string, path: string, children: BlockNode[] = []): BlockNode =>
  ({ status: "ok", path, block: { id, type: "grid" }, children }) as unknown as BlockNode;

function image(
  props: Props,
  options: { imageOrigins?: readonly string[]; target?: "screen" | "print" } = {},
): string {
  const context = {
    document: { root: ok("root", "root") },
    report: () => {},
  } as unknown as RenderContextValue;
  return renderToString(
    <RenderContext.Provider value={context}>
      <BlockEnvironmentContext.Provider
        value={{
          width: { kind: "grid", span: 12 },
          scrollElement: undefined,
          messages: messages.en,
          ...ENV_V03_DEFAULTS,
          imageOrigins: options.imageOrigins ?? [],
        }}
      >
        <Image {...makeProps(props, { target: options.target })} />
      </BlockEnvironmentContext.Provider>
    </RenderContext.Provider>,
  );
}
const view = (
  props: Props,
  state: "ok" | "blocked" | "failed",
  target: "screen" | "print" = "screen",
) =>
  renderToString(<ImageView props={props} state={state} target={target} messages={messages.en} />);

describe("image: which sources are drawn", () => {
  test("a base64 data URI is drawn with no allow list", () => {
    const out = image({ src: PNG, alt: "A chart" });
    expect(out).toContain("<img");
    expect(out).toContain(`src="${PNG}"`);
  });

  test("an https URL is blocked while imageOrigins is empty (the default)", () => {
    const out = image({ src: "https://cdn.example.com/a.png", alt: "Logo" });
    expect(out).not.toContain("<img");
    expect(out).toContain(messages.en.imageBlocked);
    expect(out).toContain("Logo");
    expect(out).toContain('data-distill-image-state="blocked"');
  });

  test("an https URL on a listed origin is drawn; any other origin is not", () => {
    const origins = ["https://cdn.example.com"];
    expect(
      image({ src: "https://cdn.example.com/a.png", alt: "x" }, { imageOrigins: origins }),
    ).toContain("<img");
    expect(
      image({ src: "https://evil.example.net/a.png", alt: "x" }, { imageOrigins: origins }),
    ).not.toContain("<img");
  });

  test("an invalid origin entry (here with a path) allows nothing", () => {
    const out = image(
      { src: "https://cdn.example.com/images/a.png", alt: "x" },
      { imageOrigins: ["https://cdn.example.com/images"] },
    );
    expect(out).not.toContain("<img");
  });

  test("a URL with userinfo is blocked even when its host is listed", () => {
    const out = image(
      { src: "https://user:pw@cdn.example.com/a.png", alt: "x" },
      { imageOrigins: ["https://cdn.example.com"] },
    );
    expect(out).not.toContain("<img");
  });
});

describe("image: the <img> element", () => {
  test("referrer policy no-referrer and async decoding", () => {
    const out = view({ src: PNG, alt: "x" }, "ok");
    expect(out).toMatch(/referrerPolicy="no-referrer"/i);
    expect(out).toContain('decoding="async"');
  });

  test("loading is lazy on screen and eager in print", () => {
    expect(view({ src: PNG, alt: "x" }, "ok", "screen")).toContain('loading="lazy"');
    expect(view({ src: PNG, alt: "x" }, "ok", "print")).toContain('loading="eager"');
  });

  test('an empty alt is a decorative image: alt="" and role=presentation', () => {
    const out = view({ src: PNG, alt: "" }, "ok");
    expect(out).toContain('alt=""');
    expect(out).toContain('role="presentation"');
    expect(view({ src: PNG, alt: "Chart" }, "ok")).not.toContain("role=");
  });

  test("width and height reserve the shape (aspect-ratio) and cap the size at the cell", () => {
    const out = view({ src: PNG, alt: "x", width: 1200, height: 800 }, "ok");
    expect(out).toContain("aspect-ratio:1200 / 800");
    expect(out).toContain("min(100%, 1200px)");
    expect(out).toContain("ds:max-w-full");
    expect(out).toContain("ds:h-auto");
  });

  test("without width and height there is no aspect-ratio", () => {
    expect(view({ src: PNG, alt: "x" }, "ok")).not.toContain("aspect-ratio");
  });

  test("a caption makes a figure with a figcaption (plain text); without one there is no figure", () => {
    const out = view({ src: PNG, alt: "x", caption: "Fig. <1>" }, "ok");
    expect(out).toMatch(
      /<figure[^>]*>.*<img.*<figcaption[^>]*>Fig\. &lt;1&gt;<\/figcaption><\/figure>/,
    );
    expect(out).toContain('dir="auto"');
    expect(view({ src: PNG, alt: "x" }, "ok")).not.toContain("<figure");
  });

  test("print avoids a break inside the figure and shrinks to the column", () => {
    expect(view({ src: PNG, alt: "x", caption: "c" }, "ok", "print")).toContain(
      "ds:break-inside-avoid",
    );
    expect(view({ src: PNG, alt: "x" }, "ok", "print")).toContain("ds:break-inside-avoid");
  });
});

describe("image: a picture that is not shown", () => {
  test("a blocked picture keeps its frame with the alt text and the blocked message", () => {
    const out = view({ src: "https://x.example.com/a.png", alt: "Sales chart" }, "blocked");
    expect(out).not.toContain("<img");
    expect(out).toContain("Sales chart");
    expect(out).toContain(messages.en.imageBlocked);
  });

  test("a picture that failed to load shows the alt text and the failure message", () => {
    const out = view({ src: PNG, alt: "Sales chart" }, "failed");
    expect(out).not.toContain("<img");
    expect(out).toContain("Sales chart");
    expect(out).toContain(messages.en.imageLoadFailed);
    expect(out).toContain('data-distill-image-state="failed"');
  });

  test("a decorative image that is not shown has only the message", () => {
    const out = view({ src: PNG, alt: "" }, "failed");
    expect(out).toContain(messages.en.imageLoadFailed);
    expect(out).not.toContain('dir="auto"');
  });

  test("the failed box keeps the reserved shape and a caption stays under it", () => {
    const out = view({ src: PNG, alt: "x", width: 400, height: 300, caption: "Cap" }, "failed");
    expect(out).toContain("aspect-ratio:400 / 300");
    expect(out).toContain("<figcaption");
  });

  test("the blocked and failed boxes keep the inline-size cap of the picture, not only its ratio", () => {
    for (const state of ["blocked", "failed"] as const) {
      const out = view({ src: PNG, alt: "x", width: 100, height: 2000 }, state);
      expect(out).toContain("aspect-ratio:100 / 2000");
      expect(out).toContain("inline-size:min(100%, 100px)");
    }
    const ok = view({ src: PNG, alt: "x", width: 100, height: 2000 }, "ok");
    expect(ok).toContain("inline-size:min(100%, 100px)");
  });

  test("without both sizes the box has no style, as the picture has none", () => {
    expect(view({ src: PNG, alt: "x", width: 100 }, "failed")).not.toContain("style=");
  });

  test("alt text is text: markup in it is escaped", () => {
    const out = view({ src: PNG, alt: "<script>alert(1)</script>" }, "blocked");
    expect(out).not.toContain("<script");
  });
});

describe("blockFieldPath: the diagnostic path of a leaf", () => {
  const root = ok("root", "root", [
    ok("a", "root.children[0]"),
    ok("g", "root.children[1]", [ok("b", "root.children[1].children[0]")]),
  ]);

  test("is the node's structural path plus the field, in the parser's array shape", () => {
    expect(blockFieldPath(root, "a", "props", "src")).toEqual([
      "root",
      "children",
      0,
      "props",
      "src",
    ]);
    expect(blockFieldPath(root, "b", "props", "src")).toEqual([
      "root",
      "children",
      1,
      "children",
      0,
      "props",
      "src",
    ]);
  });

  test("two blocks never share a path (report() removes repeats by code + path)", () => {
    expect(blockFieldPath(root, "a", "props", "src")).not.toEqual(
      blockFieldPath(root, "b", "props", "src"),
    );
  });

  test("the same block gives the same path in the screen and the print tree", () => {
    expect(blockFieldPath(root, "b", "props", "src")).toEqual(
      blockFieldPath(root, "b", "props", "src"),
    );
  });

  test("an id that is not in the document still gives a path (the field only)", () => {
    expect(blockFieldPath(root, "missing", "props", "src")).toEqual(["props", "src"]);
  });

  test("a repeated id belongs to the first node in document order", () => {
    const dup = ok("root", "root", [ok("x", "root.children[0]"), ok("x", "root.children[1]")]);
    expect(blockFieldPath(dup, "x", "props")).toEqual(["root", "children", 0, "props"]);
  });
});

describe("outcomeToReport: a kept result is re-sent only for the src it belongs to", () => {
  test("the same src gets its result again (the frame reset the block to pending)", () => {
    expect(outcomeToReport({ src: PNG, status: "success" }, PNG)).toBe("success");
    expect(outcomeToReport({ src: "blocked-url", status: "error" }, "blocked-url")).toBe("error");
  });

  test("a new src gets nothing: the old picture's result is not the new picture's", () => {
    expect(outcomeToReport({ src: PNG, status: "success" }, "data:image/gif;base64,R0lGOD==")).toBe(
      undefined,
    );
    expect(outcomeToReport({ src: PNG, status: "success" }, "https://blocked.example/x.png")).toBe(
      undefined,
    );
  });

  test("nothing kept, nothing to send", () => {
    expect(outcomeToReport(undefined, PNG)).toBe(undefined);
  });
});

describe("forgetFailure: a failure belongs to the src that failed", () => {
  test("it stays while the same src is shown", () => {
    expect(forgetFailure("a", "a")).toBe("a");
    expect(forgetFailure(undefined, "a")).toBe(undefined);
  });

  test("a different src forgets it, so A -> B -> A tries A again", () => {
    let failed: string | undefined = "a"; // A failed
    failed = forgetFailure(failed, "b"); // the render for B
    expect(failed).toBe(undefined);
    failed = forgetFailure(failed, "a"); // back to A: not failed any more, the <img> mounts and loads
    expect(failed).toBe(undefined);
  });
});

describe("statusOnFailure: a block settles also when its picture is already known to be broken", () => {
  test("print settles as an error, screen as success (the screen block settled at mount)", () => {
    expect(statusOnFailure("print")).toBe("error");
    expect(statusOnFailure("screen")).toBe("success");
  });
});

describe("needsDecode: a complete picture without a natural size is not judged by that size", () => {
  test("complete with no natural size (broken, or an SVG without an intrinsic size) asks decode()", () => {
    expect(needsDecode({ complete: true, naturalWidth: 0 }, "screen")).toBe(true);
    expect(needsDecode({ complete: true, naturalWidth: 0 }, "print")).toBe(true);
  });

  test("a complete picture with a size needs decode() only in print (a snapshot reads a decoded bitmap)", () => {
    expect(needsDecode({ complete: true, naturalWidth: 40 }, "screen")).toBe(false);
    expect(needsDecode({ complete: true, naturalWidth: 40 }, "print")).toBe(true);
  });

  test("an incomplete picture waits for its load / error event", () => {
    expect(needsDecode({ complete: false, naturalWidth: 0 }, "screen")).toBe(false);
    expect(needsDecode({ complete: false, naturalWidth: 0 }, "print")).toBe(false);
  });
});
