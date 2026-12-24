import { useId } from "react";
import { useBlockHeadingLevel } from "../containers/section-heading.ts";
import type { CardProps } from "../internal/contracts.ts";
import { HeaderSlot, useCustomHeader } from "./block-slots.tsx";

export function Card({ title, description, children, footer }: CardProps) {
  const titleId = useId();
  const Heading = `h${useBlockHeadingLevel()}` as const;
  // The schema allows "" for title / description: treat it as absent (no empty heading or label).
  // A title with only whitespace is absent too, the same rule as the switch's `hasText`.
  const hasTitle = title !== undefined && title.trim() !== "";
  const hasDescription = description !== undefined && description.trim() !== "";
  const customHeader = useCustomHeader();
  const hasFooter = footer !== undefined && footer !== null && footer !== false;
  return (
    <section
      aria-labelledby={hasTitle && !customHeader ? titleId : undefined}
      aria-label={hasTitle && customHeader ? title : undefined}
      data-ds-card=""
      className="ds:flex ds:min-w-0 ds:flex-col ds:gap-[calc(var(--ds-space-unit)*3)] ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:p-(--ds-card-padding) ds:text-(color:--ds-card-fg) ds:in-data-[distill-target=print]:rounded-none ds:in-data-[distill-target=print]:border-x-0 ds:in-data-[distill-target=print]:px-0"
    >
      {(hasTitle || hasDescription) && (
        <HeaderSlot>
          <header data-ds-block-title="" className="ds:flex ds:flex-col ds:gap-1">
            {hasTitle && (
              <Heading
                id={titleId}
                className="ds:m-0 ds:text-(length:--ds-h4-size) ds:leading-[var(--ds-heading-line-height,1.375)] ds:font-semibold"
              >
                {title}
              </Heading>
            )}
            {hasDescription && (
              <p className="ds:m-0 ds:text-sm ds:text-(color:--ds-muted-fg)">{description}</p>
            )}
          </header>
        </HeaderSlot>
      )}
      {children}
      {hasFooter && (
        <footer className="ds:border-0 ds:border-t ds:border-solid ds:border-(color:--ds-border) ds:pt-2 ds:text-sm ds:text-(color:--ds-muted-fg)">
          {footer}
        </footer>
      )}
    </section>
  );
}
