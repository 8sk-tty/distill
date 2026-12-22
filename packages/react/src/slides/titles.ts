import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { presentText } from "../blocks/present-text.ts";
import type { SectionNumbers } from "../containers/section-numbering.ts";
import { interpolate } from "../i18n/index.ts";
import type { Messages } from "../internal/contracts.ts";
import type { PlannedSlide } from "./plan/index.ts";

/** A section's title after its number, if it has one. Undefined for an untitled section. */
export function sectionLabel(section: OkBlockNode, numbers: SectionNumbers): string | undefined {
  const title = presentText(section.block.title);
  const number = numbers.get(section.path);
  return title !== undefined && number ? `${number.join(".")} ${title}` : title;
}

/**
 * The title of a slide: the section's number and title, with 「（続き n/total）」 from the second part
 * on. Undefined outside a titled section.
 */
export function slideTitle(
  slide: PlannedSlide,
  numbers: SectionNumbers,
  messages: Pick<Messages, "slideContinued">,
): string | undefined {
  const section = slide.section;
  const title = presentText(section?.block.title);
  if (section === undefined || title === undefined) return undefined;
  const label = sectionLabel(section, numbers)!;
  if (slide.part <= 1) return label;
  const part = interpolate(messages.slideContinued, {
    n: String(slide.part),
    total: String(slide.total),
  });
  // Full-width parentheses for Japanese text, a space and ASCII ones otherwise.
  return /[\u3040-\u30ff\u3400-\u9fff]/.test(part) ? `${label}（${part}）` : `${label} (${part})`;
}
