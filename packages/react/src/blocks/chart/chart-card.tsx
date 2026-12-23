// The card of a chart. With a `blockHeader` slot the header goes through the slot, whose default is the header the
// card draws (the same markup as `ui/card.tsx`, which takes only strings).
import { useContext, type ReactNode } from "react";
import { useBlockHeadingLevel } from "../../containers/section-heading.ts";
import { BlockHeaderSlot, SlotsContext } from "../../renderer/slots.tsx";
import type { BlockComponentProps } from "../../types.ts";
import { Card } from "../../ui/index.tsx";
import { presentText } from "../present-text.ts";

export function ChartCard({
  block,
  children,
}: {
  block: BlockComponentProps<unknown>["block"];
  children: ReactNode;
}) {
  const slotted = useContext(SlotsContext)?.blockHeader !== undefined;
  const headingLevel = useBlockHeadingLevel();
  const title = presentText(block.title);
  const description = presentText(block.description);
  if (!slotted)
    return (
      <Card title={block.title} description={description}>
        {children}
      </Card>
    );
  const Heading = `h${headingLevel}` as const;
  return (
    <Card>
      <BlockHeaderSlot block={block} headingLevel={headingLevel}>
        {(title !== undefined || description !== undefined) && (
          <header data-ds-block-title="" className="ds:flex ds:flex-col ds:gap-1">
            {title !== undefined && (
              <Heading className="ds:m-0 ds:text-base ds:leading-snug ds:font-semibold">
                {title}
              </Heading>
            )}
            {description !== undefined && (
              <p className="ds:m-0 ds:text-sm ds:text-(color:--ds-muted-fg)">{description}</p>
            )}
          </header>
        )}
      </BlockHeaderSlot>
      {children}
    </Card>
  );
}
