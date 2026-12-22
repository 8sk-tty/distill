// The colours the Renderer decides for an adapter (docs/design/v1/m6.md 3.1): CSS colour strings, so a host's override
// and dark mode apply to whatever can read CSS variables. The adapter never picks a colour from a tone or an index.
import type { ChartThemeColors, ReferenceTone } from "./adapter.ts";

export const THEME_COLORS: ChartThemeColors = {
  fg: { color: "var(--ds-fg)" },
  bg: { color: "var(--ds-bg)" },
  mutedFg: { color: "var(--ds-muted-fg)" },
  border: { color: "var(--ds-border)" },
  card: { color: "var(--ds-card)" },
  cardFg: { color: "var(--ds-card-fg)" },
  positive: { color: "var(--ds-positive)" },
  negative: { color: "var(--ds-negative)" },
};

/** The colour of a reference line by its tone. */
export const TONE_COLOR: Record<ReferenceTone, string> = {
  neutral: "var(--ds-tone-neutral-fg)",
  positive: "var(--ds-tone-success-fg)",
  negative: "var(--ds-tone-danger-fg)",
  warning: "var(--ds-tone-warning-fg)",
};
