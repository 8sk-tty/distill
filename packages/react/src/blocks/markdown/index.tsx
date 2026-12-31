import { type ComponentProps, type JSX, useContext, useEffect, useMemo, useRef } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import { MARKDOWN_MAX_CODE_POINTS } from "@8sk-tty/distill-schema/internal";
import type { BlockComponentProps, SettleStatus } from "../../types.ts";
import { Card } from "../../ui/index.tsx";
import { presentText } from "../present-text.ts";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import { remarkGfmReading } from "./gfm.ts";
import { isAllowedHref, isWebHref } from "./href.ts";
import { BlockSourceContext, SettledEmpty } from "../../ui/block-slots.tsx";
import { useBlockDiagnostic } from "../diagnostic-path.ts";
import { remarkTreeLimits, tooHeavyToParse } from "./limits.ts";

interface MarkdownProps {
  content: string;
}

type Tag<K extends keyof JSX.IntrinsicElements> = Omit<ComponentProps<K>, "ref"> & {
  node?: unknown;
};

/**
 * AI-written text is never rendered as HTML (AGENTS.md):
 * - `skipHtml` drops raw HTML from the source (no `rehype-raw`),
 * - images are replaced by their alt text,
 * - links go through `isAllowedHref`; a rejected link is plain text,
 * - every element is styled with `ds:` utilities only.
 */
/**
 * Literal classes for the Tailwind scanner. GFM `left` / `right` are written as the logical
 * `start` / `end` (the same in left-to-right text, mirrored in a right-to-left document). A column
 * without alignment follows the text direction (`ds:text-start`) for a header, since the browser
 * would centre `th`; a cell inherits.
 */
export function alignClass(align: unknown, header = false): string {
  return align === "left"
    ? "ds:text-start"
    : align === "center"
      ? "ds:text-center"
      : align === "right"
        ? "ds:text-end"
        : header
          ? "ds:text-start"
          : "";
}

const PARAGRAPH_CLASS =
  "ds:my-2 ds:leading-[var(--ds-line-height,1.625)] ds:wrap-anywhere ds:first:mt-0 ds:last:mb-0";
const LINK_CLASS =
  "ds:text-primary ds:underline ds:underline-offset-2 ds:wrap-anywhere ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)";

/**
 * On paper nothing may be clipped (no scrolling): in print `pre` wraps and the table fits the page
 * with wrapping cells. Chosen by the `target` prop, not by a `print:` variant.
 */
function createComponents(print: boolean): Components {
  return {
    a: (props: Tag<"a"> & { "data-footnote-backref"?: unknown }) => {
      const { node: _node, href, children } = props;
      // Footnotes: `gfm.ts` reads them as remark-gfm does. Fragment links are not allowed (http / https /
      // mailto only), so a footnote reference stays plain text and its "↩" back link is dropped.
      if (props["data-footnote-backref"] !== undefined) return null;
      if (!isAllowedHref(href)) return <>{children}</>;
      const url = href.trim();
      // A new tab only for web links; mailto: hands over to the mail client in place.
      return isWebHref(url) ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
          {children}
        </a>
      ) : (
        <a href={url} className={LINK_CLASS}>
          {children}
        </a>
      );
    },
    img: ({ node: _node, alt }: Tag<"img">) => <>{alt ?? ""}</>,
    h1: ({ node: _node, children }: Tag<"h1">) => (
      <h1 className="ds:mt-4 ds:mb-2 ds:text-(length:--ds-h2-size) ds:leading-[var(--ds-heading-line-height,1.4)] ds:font-semibold ds:first:mt-0">
        {children}
      </h1>
    ),
    // The sr-only "Footnotes" heading that react-markdown adds is English text no message can replace: dropped.
    h2: ({ node: _node, id, children }: Tag<"h2">) =>
      id === "footnote-label" ? null : (
        <h2 className="ds:mt-4 ds:mb-2 ds:text-(length:--ds-h3-size) ds:leading-[var(--ds-heading-line-height,calc(1.75/1.125))] ds:font-semibold ds:first:mt-0">
          {children}
        </h2>
      ),
    h3: ({ node: _node, children }: Tag<"h3">) => (
      <h3 className="ds:mt-3 ds:mb-1.5 ds:text-(length:--ds-h4-size) ds:leading-[var(--ds-heading-line-height,1.5)] ds:font-semibold ds:first:mt-0">
        {children}
      </h3>
    ),
    h4: ({ node: _node, children }: Tag<"h4">) => (
      <h4 className="ds:mt-3 ds:mb-1 ds:text-sm ds:font-semibold ds:first:mt-0">{children}</h4>
    ),
    h5: ({ node: _node, children }: Tag<"h5">) => (
      <h5 className="ds:mt-3 ds:mb-1 ds:text-sm ds:font-medium ds:first:mt-0">{children}</h5>
    ),
    h6: ({ node: _node, children }: Tag<"h6">) => (
      <h6 className="ds:mt-3 ds:mb-1 ds:text-sm ds:font-medium ds:text-muted-fg ds:first:mt-0">
        {children}
      </h6>
    ),
    p: ({ node: _node, children }: Tag<"p">) => <p className={PARAGRAPH_CLASS}>{children}</p>,
    ul: ({ node: _node, children }: Tag<"ul">) => (
      <ul className="ds:my-2 ds:list-disc ds:ps-6">{children}</ul>
    ),
    ol: ({ node: _node, start, children }: Tag<"ol">) => (
      <ol start={start} className="ds:my-2 ds:list-decimal ds:ps-6">
        {children}
      </ol>
    ),
    li: ({ node: _node, children }: Tag<"li">) => (
      <li className="ds:my-0.5 ds:wrap-anywhere">{children}</li>
    ),
    blockquote: ({ node: _node, children }: Tag<"blockquote">) => (
      <blockquote className="ds:mx-0 ds:my-2 ds:border-0 ds:border-s-4 ds:border-solid ds:border-border ds:ps-3 ds:text-muted-fg">
        {children}
      </blockquote>
    ),
    hr: () => (
      <hr className="ds:mx-0 ds:my-4 ds:h-0 ds:border-0 ds:border-t ds:border-solid ds:border-border" />
    ),
    pre: ({ node: _node, children }: Tag<"pre">) => (
      <pre
        className={
          print
            ? "ds:mx-0 ds:my-2 ds:rounded-md ds:bg-muted ds:p-3 ds:text-sm ds:whitespace-pre-wrap ds:wrap-anywhere"
            : "ds:mx-0 ds:my-2 ds:overflow-x-auto ds:rounded-md ds:bg-muted ds:p-3 ds:text-sm"
        }
      >
        {children}
      </pre>
    ),
    code: ({ node: _node, children }: Tag<"code">) => (
      <code className="ds:rounded-sm ds:bg-muted ds:px-1 ds:font-mono ds:text-[0.9em]">
        {children}
      </code>
    ),
    // Screen: a wide table scrolls inside the block; the page never overflows.
    // Print: no scroller; the table is fixed to the page width and its cells wrap.
    table: ({ node: _node, children }: Tag<"table">) =>
      print ? (
        <div className="ds:my-2 ds:max-w-full">
          <table className="ds:w-full ds:table-fixed ds:border-collapse ds:text-sm">
            {children}
          </table>
        </div>
      ) : (
        <div className="ds:my-2 ds:max-w-full ds:overflow-x-auto">
          <table className="ds:w-full ds:border-collapse ds:text-sm">{children}</table>
        </div>
      ),
    // GFM column alignment (`:--`, `:-:`, `--:`) arrives as style.textAlign; mapped to classes (no inline style).
    th: ({ node: _node, style, children }: Tag<"th">) => (
      <th
        className={`ds:border ds:border-solid ds:border-border ds:bg-muted ds:px-2 ds:py-1 ds:font-semibold ${print ? "ds:wrap-anywhere " : ""}${alignClass(style?.textAlign, true)}`}
      >
        {children}
      </th>
    ),
    td: ({ node: _node, style, children }: Tag<"td">) => (
      <td
        className={`ds:border ds:border-solid ds:border-border ds:px-2 ds:py-1 ${print ? "ds:wrap-anywhere " : ""}${alignClass(style?.textAlign)}`}
      >
        {children}
      </td>
    ),
  };
}

/**
 * How a markdown text is drawn:
 * - `block` (default): every element, as the markdown block does;
 * - `headingsAsParagraph`: `#`..`######` become ordinary paragraphs, so text inside another
 *   block (a callout, a note) cannot add headings to the document outline;
 * - `headingsAsBold`: the same, but each heading is a bold paragraph (`<p><strong>`), so it still reads
 *   as a heading (the insight summary). The heading's text is parsed as usual: emphasis and code spans
 *   inside it stay what they are;
 * - `inlineOnly`: only inline elements (emphasis, code, links); a block-level element is
 *   unwrapped to its text, paragraphs are separated by a space, an image shows its alt text, and
 *   the GFM footnote section (label, bodies) and its references are removed. For a single line
 *   such as a caption, source or footnote.
 * None of them renders raw HTML (AGENTS.md).
 */
export type MarkdownVariant = "block" | "headingsAsParagraph" | "headingsAsBold" | "inlineOnly";

/**
 * What `inlineOnly` lets react-markdown keep; any other element is unwrapped to its text.
 * `p` and `img` are listed so their components run (the space after a paragraph, the alt text);
 * `section` is listed only so its component can drop the footnote section whole, since unwrapping
 * it would leave the label and the footnote bodies in the text.
 */
const INLINE_ELEMENTS = ["a", "strong", "em", "del", "code", "br", "p", "img", "section"] as const;

function createVariantComponents(print: boolean, variant: MarkdownVariant): Components {
  const base = createComponents(print);
  if (variant === "headingsAsParagraph") {
    const { p } = base;
    // The sr-only footnote heading stays dropped (see `h2` in `createComponents`).
    const h2 = ({ node: _node, id, children }: Tag<"h2">) =>
      id === "footnote-label" ? null : <p {...{ children }} className={PARAGRAPH_CLASS} />;
    return { ...base, h1: p, h2, h3: p, h4: p, h5: p, h6: p };
  }
  if (variant === "headingsAsBold") {
    const heading = ({ node: _node, children }: Tag<"h1">) => (
      <p className={PARAGRAPH_CLASS}>
        <strong>{children}</strong>
      </p>
    );
    // The sr-only footnote heading stays dropped (see `h2` in `createComponents`).
    const h2 = ({ node: _node, id, children }: Tag<"h2">) =>
      id === "footnote-label" ? null : heading({ children });
    return { ...base, h1: heading, h2, h3: heading, h4: heading, h5: heading, h6: heading };
  }
  if (variant === "inlineOnly") {
    const { a } = base as { a: (props: Tag<"a">) => JSX.Element | null };
    return {
      // A footnote reference points at a body that is removed below: dropped too, so no stray number.
      a: (props: Tag<"a"> & { "data-footnote-ref"?: unknown }) =>
        props["data-footnote-ref"] !== undefined ? null : a(props),
      code: base.code,
      img: base.img,
      p: ({ node: _node, children }: Tag<"p">) => <>{children} </>,
      // In GFM markdown (no raw HTML) a `section` is only the footnote section.
      section: () => null,
    };
  }
  return base;
}

const COMPONENTS: Record<"screen" | "print", Record<MarkdownVariant, Components>> = {
  screen: {
    block: createComponents(false),
    headingsAsParagraph: createVariantComponents(false, "headingsAsParagraph"),
    headingsAsBold: createVariantComponents(false, "headingsAsBold"),
    inlineOnly: createVariantComponents(false, "inlineOnly"),
  },
  print: {
    block: createComponents(true),
    headingsAsParagraph: createVariantComponents(true, "headingsAsParagraph"),
    headingsAsBold: createVariantComponents(true, "headingsAsBold"),
    inlineOnly: createVariantComponents(true, "inlineOnly"),
  },
};

const REMARK_PLUGINS = [remarkGfmReading, remarkTreeLimits];

/** `urlTransform` runs before `components`; both apply the same allow-list. */
const urlTransform = (url: string): string => (isAllowedHref(url) ? url.trim() : "");

/**
 * The drawn markdown, or nothing when the source is too heavy to parse, its tree is over a limit or it cannot be parsed
 * (m9.md 3.5). `ReactMarkdown` has no hooks and is called as a function, so that what it throws is
 * caught here: an error boundary would not catch it in SSR.
 */
function format(
  content: string,
  variant: MarkdownVariant,
  target: "screen" | "print",
): JSX.Element | undefined {
  if (tooHeavyToParse(content)) return undefined;
  try {
    return ReactMarkdown({
      children: content,
      remarkPlugins: REMARK_PLUGINS,
      skipHtml: true,
      components: COMPONENTS[target][variant],
      urlTransform,
      ...(variant === "inlineOnly"
        ? { allowedElements: INLINE_ELEMENTS as unknown as string[], unwrapDisallowed: true }
        : {}),
    });
  } catch {
    return undefined;
  }
}

/**
 * Draws markdown text without a card or settlement: for blocks that show markdown inside their
 * own chrome (callout, image caption, notes). `variant` picks what may appear (see
 * `MarkdownVariant`); `target` only changes how `pre` and tables fit the page.
 *
 * A text over the limits of `limits.ts` (or one the parser throws on) is shown whole as plain
 * text, and the block it is drawn in reports `markdown_too_complex` once.
 */
export function MarkdownContent({
  content,
  variant = "block",
  target = "screen",
}: {
  content: string;
  variant?: MarkdownVariant;
  target?: "screen" | "print";
}) {
  const formatted = useMemo(
    () => format(content, variant, target === "print" ? "print" : "screen"),
    [content, variant, target],
  );
  const plain = formatted === undefined;
  const blockId = useContext(BlockSourceContext)?.id;
  const report = useBlockDiagnostic(blockId ?? "");
  useEffect(() => {
    if (!plain || blockId === undefined) return;
    report({
      code: "markdown_too_complex",
      // One field for every text of the block, so a block is reported once.
      field: ["props"],
      message: `This text is over ${MARKDOWN_MAX_CODE_POINTS} characters, nested too deeply (in a line or as a whole), has too many table cells, emphasis or link marks, or links to long addresses, or cannot be parsed, so it is shown without formatting.`,
    });
  }, [plain, blockId, report]);
  if (formatted !== undefined) return formatted;
  return (
    <span
      className={`ds:whitespace-pre-wrap ds:wrap-anywhere${variant === "inlineOnly" ? "" : " ds:block"}`}
    >
      {content}
    </span>
  );
}

function widthKey(width: ReturnType<typeof useBlockEnvironment>["width"]): string {
  return width.kind === "grid" ? `grid:${width.span}` : `flow:${width.width}`;
}

export function Markdown({
  block,
  mode,
  target,
  tier,
  reportSettled,
}: BlockComponentProps<MarkdownProps>) {
  const { width, messages } = useBlockEnvironment();
  const content = block.props.content;
  const status: SettleStatus = content.trim() === "" ? "empty" : "success";

  // Settlement: after commit, once per input change (never during render: R2 / StrictMode).
  const latest = useRef(reportSettled);
  useEffect(() => {
    latest.current = reportSettled;
  });
  const wKey = widthKey(width);
  useEffect(() => {
    latest.current(status);
  }, [status, content, mode, target, tier, wKey]);

  return (
    <Card title={block.title} description={presentText(block.description)}>
      {status === "empty" ? (
        <SettledEmpty status={status} className="ds:m-0 ds:text-sm ds:text-muted-fg">
          {messages.empty}
        </SettledEmpty>
      ) : (
        <div data-distill-settled={status} className="ds:min-w-0 ds:max-w-full">
          <MarkdownContent content={content} target={target} />
        </div>
      )}
    </Card>
  );
}
