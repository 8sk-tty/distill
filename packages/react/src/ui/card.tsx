import { useId } from "react";
import type { CardProps } from "../internal/contracts.ts";

export function Card({ title, description, children, footer }: CardProps) {
  const titleId = useId();
  const hasFooter = footer !== undefined && footer !== null && footer !== false;
  return (
    <section
      aria-labelledby={title !== undefined ? titleId : undefined}
      className="ds:flex ds:min-w-0 ds:flex-col ds:gap-3 ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:p-4 ds:text-(color:--ds-card-fg)"
    >
      {(title !== undefined || description !== undefined) && (
        <header className="ds:flex ds:flex-col ds:gap-1">
          {title !== undefined && (
            <h3 id={titleId} className="ds:m-0 ds:text-base ds:leading-snug ds:font-semibold">
              {title}
            </h3>
          )}
          {description !== undefined && <p className="ds:m-0 ds:text-sm ds:text-(color:--ds-muted-fg)">{description}</p>}
        </header>
      )}
      {children}
      {hasFooter && (
        <footer className="ds:border-0 ds:border-t ds:border-solid ds:border-(color:--ds-border) ds:pt-2 ds:text-sm ds:text-(color:--ds-muted-fg)">{footer}</footer>
      )}
    </section>
  );
}
