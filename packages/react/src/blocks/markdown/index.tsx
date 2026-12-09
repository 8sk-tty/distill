import { type ComponentProps, type JSX, useEffect, useRef } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { BlockComponentProps, SettleStatus } from "../../types.ts";
import { Card } from "../../ui/index.tsx";
import { presentText } from "../present-text.ts";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import { isAllowedHref, isWebHref } from "./href.ts";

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
 * Literal classes for the Tailwind scanner. A column without alignment follows the text direction
 * (`ds:text-start`) for a header, since the browser would centre `th`; a cell inherits.
 */
export function alignClass(align: unknown, header = false): string {
  return align === "left"
    ? "ds:text-left"
    : align === "center"
      ? "ds:text-center"
      : align === "right"
        ? "ds:text-right"
        : header
          ? "ds:text-start"
          : "";
}

const LINK_CLASS = "ds:text-primary ds:underline ds:underline-offset-2 ds:wrap-anywhere";

/**
 * On paper nothing may be clipped (no scrolling): in print `pre` wraps and the table fits the page
 * with wrapping cells. Chosen by the `target` prop, not by a `print:` variant.
 */
function createComponents(print: boolean): Components {
  return {
    a: (props: Tag<"a"> & { "data-footnote-backref"?: unknown }) => {
      const { node: _node, href, children } = props;
      // Footnotes: remark-gfm 4 cannot turn them off. Fragment links are not allowed (http / https /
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
      <h1 className="ds:mt-4 ds:mb-2 ds:text-xl ds:font-semibold ds:first:mt-0">{children}</h1>
    ),
    // The sr-only "Footnotes" heading that remark-gfm adds is English text no message can replace: dropped.
    h2: ({ node: _node, id, children }: Tag<"h2">) =>
      id === "footnote-label" ? null : (
        <h2 className="ds:mt-4 ds:mb-2 ds:text-lg ds:font-semibold ds:first:mt-0">{children}</h2>
      ),
    h3: ({ node: _node, children }: Tag<"h3">) => (
      <h3 className="ds:mt-3 ds:mb-1.5 ds:text-base ds:font-semibold ds:first:mt-0">{children}</h3>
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
    p: ({ node: _node, children }: Tag<"p">) => (
      <p className="ds:my-2 ds:leading-relaxed ds:wrap-anywhere ds:first:mt-0 ds:last:mb-0">
        {children}
      </p>
    ),
    ul: ({ node: _node, children }: Tag<"ul">) => (
      <ul className="ds:my-2 ds:list-disc ds:pl-6">{children}</ul>
    ),
    ol: ({ node: _node, start, children }: Tag<"ol">) => (
      <ol start={start} className="ds:my-2 ds:list-decimal ds:pl-6">
        {children}
      </ol>
    ),
    li: ({ node: _node, children }: Tag<"li">) => (
      <li className="ds:my-0.5 ds:wrap-anywhere">{children}</li>
    ),
    blockquote: ({ node: _node, children }: Tag<"blockquote">) => (
      <blockquote className="ds:mx-0 ds:my-2 ds:border-0 ds:border-l-4 ds:border-solid ds:border-border ds:pl-3 ds:text-muted-fg">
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

const SCREEN_COMPONENTS = createComponents(false);
const PRINT_COMPONENTS = createComponents(true);

const REMARK_PLUGINS = [remarkGfm];

/** `urlTransform` runs before `components`; both apply the same allow-list. */
const urlTransform = (url: string): string => (isAllowedHref(url) ? url.trim() : "");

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
        <p data-distill-settled={status} className="ds:m-0 ds:text-sm ds:text-muted-fg">
          {messages.empty}
        </p>
      ) : (
        <div data-distill-settled={status} className="ds:min-w-0 ds:max-w-full">
          <ReactMarkdown
            remarkPlugins={REMARK_PLUGINS}
            skipHtml
            components={target === "print" ? PRINT_COMPONENTS : SCREEN_COMPONENTS}
            urlTransform={urlTransform}
          >
            {content}
          </ReactMarkdown>
        </div>
      )}
    </Card>
  );
}
