import type { ParsedDocument } from "@8sk-tty/distill-schema";
import { openPathFor } from "./section-open.ts";

/** Opens the section `sectionId` and every closed section around it (a table of contents jump). */
export function openSectionPath(
  ctx: {
    document: ParsedDocument;
    setOpenSection(sectionId: string, open: boolean): void;
  },
  sectionId: string,
): void {
  for (const id of openPathFor(ctx.document, sectionId)) ctx.setOpenSection(id, true);
  ctx.setOpenSection(sectionId, true);
}

/**
 * Scrolls to and focuses the heading of a section. `frame` is the section's block frame (the element
 * with `ctx.blockDomId(sectionId)`). Call it after the commit that opened the section.
 */
export function focusSectionHeading(frame: Element): void {
  const heading = frame.querySelector<HTMLElement>("h2, h3, h4, h5, h6");
  if (!heading) return;
  heading.setAttribute("tabindex", "-1");
  heading.scrollIntoView({ block: "start" });
  heading.focus({ preventScroll: true });
}
