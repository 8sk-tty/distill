import { type ComponentProps, type JSX, useEffect, useRef } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { BlockComponentProps, SettleStatus } from "../../types.ts";
import { Card } from "../../ui/index.tsx";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import { isAllowedHref } from "./href.ts";

interface MarkdownProps {
  content: string;
}

type Tag<K extends keyof JSX.IntrinsicElements> = Omit<ComponentProps<K>, "ref"> & { node?: unknown };

/**
 * AI-written text is never rendered as HTML (AGENTS.md):
 * - `skipHtml` drops raw HTML from the source (no `rehype-raw`),
 * - images are replaced by their alt text,
 * - links go through `isAllowedHref`; a rejected link is plain text,
 * - every element is styled with `ds:` utilities only.
 */
const components: Components = {
  a: ({ node: _node, href, children }: Tag<"a">) =>
    isAllowedHref(href) ? (
      <a href={href.trim()} target="_blank" rel="noopener noreferrer" className="ds:text-(color:--ds-primary) ds:underline ds:underline-offset-2 ds:wrap-anywhere">
        {children}
      </a>
    ) : (
      <>{children}</>
    ),
  img: ({ node: _node, alt }: Tag<"img">) => <>{alt ?? ""}</>,
  h1: ({ node: _node, children }: Tag<"h1">) => <h1 className="ds:mt-4 ds:mb-2 ds:text-xl ds:font-semibold ds:first:mt-0">{children}</h1>,
  h2: ({ node: _node, children }: Tag<"h2">) => <h2 className="ds:mt-4 ds:mb-2 ds:text-lg ds:font-semibold ds:first:mt-0">{children}</h2>,
  h3: ({ node: _node, children }: Tag<"h3">) => <h3 className="ds:mt-3 ds:mb-1.5 ds:text-base ds:font-semibold ds:first:mt-0">{children}</h3>,
  h4: ({ node: _node, children }: Tag<"h4">) => <h4 className="ds:mt-3 ds:mb-1 ds:text-sm ds:font-semibold ds:first:mt-0">{children}</h4>,
  h5: ({ node: _node, children }: Tag<"h5">) => <h5 className="ds:mt-3 ds:mb-1 ds:text-sm ds:font-medium ds:first:mt-0">{children}</h5>,
  h6: ({ node: _node, children }: Tag<"h6">) => <h6 className="ds:mt-3 ds:mb-1 ds:text-sm ds:font-medium ds:opacity-70 ds:first:mt-0">{children}</h6>,
  p: ({ node: _node, children }: Tag<"p">) => <p className="ds:my-2 ds:leading-relaxed ds:wrap-anywhere ds:first:mt-0 ds:last:mb-0">{children}</p>,
  ul: ({ node: _node, children }: Tag<"ul">) => <ul className="ds:my-2 ds:list-disc ds:pl-6">{children}</ul>,
  ol: ({ node: _node, children }: Tag<"ol">) => <ol className="ds:my-2 ds:list-decimal ds:pl-6">{children}</ol>,
  li: ({ node: _node, children }: Tag<"li">) => <li className="ds:my-0.5 ds:wrap-anywhere">{children}</li>,
  blockquote: ({ node: _node, children }: Tag<"blockquote">) => (
    <blockquote className="ds:my-2 ds:border-l-4 ds:border-(color:--ds-fg)/25 ds:pl-3 ds:opacity-80">{children}</blockquote>
  ),
  hr: () => <hr className="ds:my-4 ds:border-(color:--ds-fg)/20" />,
  pre: ({ node: _node, children }: Tag<"pre">) => (
    <pre className="ds:my-2 ds:overflow-x-auto ds:rounded-(--ds-radius) ds:bg-(color:--ds-fg)/5 ds:p-3 ds:text-sm">{children}</pre>
  ),
  code: ({ node: _node, children }: Tag<"code">) => <code className="ds:rounded ds:bg-(color:--ds-fg)/5 ds:px-1 ds:font-mono ds:text-[0.9em]">{children}</code>,
  // A wide table scrolls inside the block; the page never overflows.
  table: ({ node: _node, children }: Tag<"table">) => (
    <div className="ds:my-2 ds:max-w-full ds:overflow-x-auto">
      <table className="ds:w-full ds:border-collapse ds:text-sm">{children}</table>
    </div>
  ),
  th: ({ node: _node, children }: Tag<"th">) => (
    <th className="ds:border ds:border-(color:--ds-fg)/20 ds:bg-(color:--ds-fg)/5 ds:px-2 ds:py-1 ds:text-left ds:font-semibold">{children}</th>
  ),
  td: ({ node: _node, children }: Tag<"td">) => <td className="ds:border ds:border-(color:--ds-fg)/20 ds:px-2 ds:py-1">{children}</td>,
};

const REMARK_PLUGINS = [remarkGfm];

/** `urlTransform` runs before `components`; both apply the same allow-list. */
const urlTransform = (url: string): string => (isAllowedHref(url) ? url.trim() : "");

function widthKey(width: ReturnType<typeof useBlockEnvironment>["width"]): string {
  return width.kind === "grid" ? `grid:${width.span}` : `flow:${width.width}`;
}

export function Markdown({ block, mode, target, tier, reportSettled }: BlockComponentProps<MarkdownProps>) {
  const { width } = useBlockEnvironment();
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
  }, [status, mode, target, tier, wKey]);

  return (
    <Card title={block.title} description={block.description}>
      <div data-distill-settled={status} className="ds:min-w-0 ds:max-w-full">
        <ReactMarkdown remarkPlugins={REMARK_PLUGINS} skipHtml components={components} urlTransform={urlTransform}>
          {content}
        </ReactMarkdown>
      </div>
    </Card>
  );
}
