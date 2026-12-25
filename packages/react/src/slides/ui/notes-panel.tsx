import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { InsightDetails } from "../../blocks/insight/index.tsx";
import { useRef, type ReactNode } from "react";
import { useRenderContext } from "../../renderer/context.ts";
import { useEditSlot } from "../../renderer/edit-slot.tsx";
import { useSlidesDeck } from "../context.ts";
import { BlockSourceContext } from "../../ui/block-slots.tsx";
import type { SlotBlockSource } from "../../renderer/slots.tsx";
import { slideNotes } from "./notes.ts";
import { useReturnFocus } from "./use-return-focus.ts";

type InsightProps = Parameters<typeof InsightDetails>[0];

/** The highlights and concerns of one insight, edited here while not presenting (m3.md 3.17). */
function InsightNotes({ node }: { node: OkBlockNode }): ReactNode {
  const { messages, target } = useRenderContext();
  const slot = useEditSlot(node);
  const props = {
    ...(node.block as { props: object }).props,
    ...slot.propsOverride,
  } as Pick<InsightProps, "highlights" | "concerns"> & { format?: string };
  if (!props.highlights?.length && !props.concerns?.length && !slot.replaceContent) return null;
  return (
    // The edit button is shown: a panel has no block to hover.
    <div
      data-distill-notes-block={node.block.id}
      className="ds:[&_[data-distill-edit-actions]]:opacity-100"
    >
      {slot.actions}
      {slot.replaceContent ?? (
        // The block of these texts, for what they report (`markdown_too_complex`).
        <BlockSourceContext.Provider value={node.block as SlotBlockSource}>
          <InsightDetails
            highlights={props.highlights}
            concerns={props.concerns}
            messages={messages}
            markdown={props.format === "markdown"}
            target={target}
          />
        </BlockSourceContext.Provider>
      )}
    </div>
  );
}

/** Below the slide; over it while presenting. Notes are plain text: never HTML, never markdown. */
export function NotesPanel({
  index,
  presenting,
  barHeight,
}: {
  index: number;
  presenting: boolean;
  barHeight: number;
}): ReactNode {
  const { document, state, messages } = useRenderContext();
  const { plan } = useSlidesDeck();
  const { paragraphs, insights } = slideNotes(document.root, plan.slides[index]!, state.switch);
  const panel = useRef<HTMLElement>(null);
  useReturnFocus(panel, "notes");
  return (
    <section
      ref={panel}
      aria-label={messages.slideNotes}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the panel scrolls, so the keyboard has to reach it
      tabIndex={0}
      data-distill-slide-notes=""
      className="ds:mt-2 ds:grid ds:gap-2 ds:overflow-y-auto ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:p-3 ds:text-fg ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)"
      // Above the overlay and clear of the controls at its bottom.
      style={
        presenting
          ? {
              position: "fixed",
              insetInline: 8,
              bottom: barHeight,
              maxHeight: "40vh",
              zIndex: 2147483001,
            }
          : undefined
      }
    >
      {paragraphs.map((paragraph) => (
        <p key={paragraph.key} dir="auto" className="ds:m-0 ds:wrap-anywhere">
          {paragraph.text}
        </p>
      ))}
      {insights.map((node) => (
        <InsightNotes key={node.path} node={node} />
      ))}
    </section>
  );
}
