/**
 * `page_break` (ADR 0002 D-4). Only the report on screen draws it, as a labelled dashed rule. A
 * dashboard shows nothing, and in print the break goes on the block that follows
 * (`containers/section-breaks.ts`).
 */
import { useRenderContext } from "../../renderer/context.ts";
import { useBlockEnvironment } from "../../renderer/environment.ts";

const RULE = "ds:flex-1 ds:border-0 ds:border-t ds:border-dashed ds:border-(color:--ds-border)";

export function PageBreak() {
  const ctx = useRenderContext();
  const { messages } = useBlockEnvironment();
  if (ctx.mode !== "report" || ctx.target === "print") return null;
  return (
    <div
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an `<hr>` cannot hold the label
      role="separator"
      aria-label={messages.pageBreak}
      className="ds:flex ds:items-center ds:gap-3 ds:text-xs ds:text-(color:--ds-muted-fg)"
    >
      <span aria-hidden="true" className={RULE} />
      {messages.pageBreak}
      <span aria-hidden="true" className={RULE} />
    </div>
  );
}
