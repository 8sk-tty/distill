/**
 * Pure keyboard logic of the tab list (ARIA tabs pattern, horizontal, automatic activation).
 * Returns the index to move to, or `null` when the key is not handled (the caller must then
 * leave the event alone: Tab, typing, shortcuts...). ArrowLeft / ArrowRight wrap around.
 */
export function nextChoiceIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowRight":
      return (current + 1) % count;
    case "ArrowLeft":
      return (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/**
 * Id scheme shared with the switch container. The tab list element has `id={base}`; the tab
 * of item `x` has `id={base}-tab-x` and `aria-controls={base}-panel-x`. The container renders
 * its panel as `role="tabpanel" id={choicePanelId(base, x)} aria-labelledby={choiceTabId(base, x)}`.
 * `base` is the optional `id` prop of `Tabs`; without it `Tabs` uses `useId()`.
 * Whitespace in an item id is replaced by "_" (ids must not contain spaces).
 */
export const choiceTabId = (base: string, itemId: string): string => `${base}-tab-${itemId.replace(/\s+/g, "_")}`;
export const choicePanelId = (base: string, itemId: string): string => `${base}-panel-${itemId.replace(/\s+/g, "_")}`;
