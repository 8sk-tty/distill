/**
 * The table of contents of a report (`report.toc` / `report.tocDepth`, m4.md 3.8): buttons on screen,
 * plain text in print. `RendererBody` mounts these in report mode only; the items are `toc/items.ts`.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { openSectionPath } from "../containers/section-jump.ts";
import { tocItems, type TocItem } from "../toc/items.ts";
import { jumpWhenOpen } from "../toc/jump.ts";
import { useRenderContext } from "./context.ts";

const DEFAULT_DEPTH = 2;
const INDENT = ["", "ds:ps-4", "ds:ps-8"];

function useTocItems(): TocItem[] {
  const ctx = useRenderContext();
  const report = ctx.document.report;
  if (report?.toc !== true) return [];
  return tocItems(ctx.document.root, {
    mode: "report",
    tier: ctx.tier,
    tocDepth: report.tocDepth ?? DEFAULT_DEPTH,
    switchState: ctx.state.switch,
  });
}

function TocList({
  items,
  children,
}: {
  items: TocItem[];
  children: (item: TocItem) => ReactNode;
}): ReactNode {
  const { messages } = useRenderContext();
  return (
    <>
      <p data-distill-toc-title="" className="ds:m-0 ds:text-lg ds:font-semibold">
        {messages.tocTitle}
      </p>
      <ol className="ds:m-0 ds:list-none ds:p-0">
        {items.map((item) => (
          <li key={item.path} className={`ds:wrap-anywhere ${INDENT[item.depth - 1]}`}>
            {children(item)}
          </li>
        ))}
      </ol>
    </>
  );
}

/**
 * Table of contents on screen, under the filter bar or its summary. Choosing an item opens the closed
 * sections on the way, then scrolls to the heading and focuses it. The URL does not change.
 */
export function ScreenToc(): ReactNode {
  const ctx = useRenderContext();
  const items = useTocItems();
  // Cancels the jump still waiting: a newer choice, a new document or unmounting drops it.
  const cancel = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cancel.current?.(), [ctx.document]);
  if (items.length === 0) return null;
  return (
    <nav data-distill-toc="" className="ds:mb-6" aria-label={ctx.messages.tocTitle}>
      <TocList items={items}>
        {(item) => (
          <button
            type="button"
            className="ds:min-h-11 ds:cursor-pointer ds:border-0 ds:bg-transparent ds:p-0 ds:text-start ds:[font:inherit] ds:text-inherit ds:underline ds:focus-visible:outline-2 ds:focus-visible:outline-(color:--ds-ring)"
            onClick={(event) => {
              cancel.current?.();
              const root = event.currentTarget.getRootNode() as Document | ShadowRoot;
              openSectionPath(ctx, item.id);
              const domId = ctx.blockDomId(item.id);
              cancel.current = domId === undefined ? undefined : jumpWhenOpen(root, domId);
            }}
          >
            {item.label}
          </button>
        )}
      </TocList>
    </nav>
  );
}

/** Table of contents of a printed report, after the cover and on its own page. No page numbers. */
export function PrintToc(): ReactNode {
  const items = useTocItems();
  if (items.length === 0) return null;
  return (
    <div data-distill-toc="">
      <TocList items={items}>{(item) => item.label}</TocList>
    </div>
  );
}
