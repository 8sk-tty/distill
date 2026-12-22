import type { OkBlockNode } from "@8sk-tty/distill-schema";
import type { ReactNode } from "react";
import type { SectionNumbers } from "../containers/section-numbering.ts";
import { sectionLabel } from "./titles.ts";

/** The heading of a section inside a slide's content; measured and drawn with the same markup. */
export function SlideHeading({
  section,
  numbers,
}: {
  section: OkBlockNode;
  numbers: SectionNumbers;
}): ReactNode {
  return (
    <h3 className="ds:m-0 ds:pb-2 ds:text-lg ds:leading-snug ds:font-semibold">
      {sectionLabel(section, numbers)}
    </h3>
  );
}
