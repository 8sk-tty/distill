import type { BadgeProps } from "../internal/contracts.ts";
import { IconCheck, IconCross, IconDot } from "./icons.tsx";

// Text stays in --ds-fg (always readable); the tone shows as tinted fill + border + a glyph shape.
const TONE_CLASS: Record<BadgeProps["tone"], string> = {
  positive:
    "ds:border-(color:--ds-positive) ds:bg-[color-mix(in_oklab,var(--ds-positive)_14%,transparent)]",
  negative:
    "ds:border-(color:--ds-negative) ds:bg-[color-mix(in_oklab,var(--ds-negative)_14%,transparent)]",
  neutral: "ds:border-(color:--ds-border) ds:bg-(--ds-muted)",
};

export function Badge({ tone, children }: BadgeProps) {
  return (
    <span
      data-tone={tone}
      className={`ds:inline-flex ds:items-center ds:gap-1 ds:rounded-full ds:border ds:border-solid ds:px-2 ds:py-0.5 ds:text-xs ds:leading-snug ds:font-medium ds:whitespace-nowrap ds:text-(color:--ds-fg) ${TONE_CLASS[tone]}`}
    >
      {tone === "positive" ? <IconCheck /> : tone === "negative" ? <IconCross /> : <IconDot />}
      {children}
    </span>
  );
}
