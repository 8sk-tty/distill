import type { OkBlockNode } from "@8sk-tty/distill-schema";
import type { ReactNode } from "react";
import { presentText } from "../blocks/present-text.ts";

/** The heading of a section inside a slide's content; measured and drawn with the same markup. */
export function SlideHeading({ section }: { section: OkBlockNode }): ReactNode {
  return (
    <h3 className="ds:m-0 ds:pb-2 ds:text-lg ds:leading-snug ds:font-semibold">
      {presentText(section.block.title)}
    </h3>
  );
}
