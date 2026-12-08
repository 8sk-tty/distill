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
 * of item `x` has `id={base}-tab-<x>`. Only the SELECTED tab gets `aria-controls={base}-panel-<x>`
 * (the switch renders just the selected panel). The container renders that panel as
 * `role="tabpanel" id={choicePanelId(base, x)} aria-labelledby={choiceTabId(base, x)}`.
 * `base` is the optional `id` prop of `Tabs`; without it `Tabs` uses `useId()` for the tab ids.
 *
 * The item id is escaped injectively: every UTF-8 byte of a character outside [A-Za-z0-9-] becomes
 * `%XX` ("%" and "_" included), so "a b" and "a_b" never share a DOM id. Ids may contain "%".
 */
const encoder = new TextEncoder();
function escapeIdPart(itemId: string): string {
  let out = "";
  for (const ch of itemId) {
    if (/[A-Za-z0-9-]/.test(ch)) out += ch;
    else for (const byte of encoder.encode(ch)) out += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}
export const choiceTabId = (base: string, itemId: string): string => `${base}-tab-${escapeIdPart(itemId)}`;
export const choicePanelId = (base: string, itemId: string): string => `${base}-panel-${escapeIdPart(itemId)}`;
