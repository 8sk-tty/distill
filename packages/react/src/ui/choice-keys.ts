/**
 * Pure keyboard logic of the tab list (ARIA tabs pattern, horizontal, automatic activation).
 * Returns the index to move to, or `null` when the key is not handled (the caller must then
 * leave the event alone: Tab, typing, shortcuts...). ArrowLeft / ArrowRight wrap around. They are VISUAL
 * directions: in a right-to-left list (`dir` "rtl") the first tab is on the right, so ArrowLeft is "next" and
 * ArrowRight is "previous". Home / End do not depend on the direction.
 */
export function nextChoiceIndex(
  key: string,
  current: number,
  count: number,
  dir: "ltr" | "rtl" = "ltr",
): number | null {
  if (count <= 0) return null;
  const forward = dir === "rtl" ? "ArrowLeft" : "ArrowRight";
  const backward = dir === "rtl" ? "ArrowRight" : "ArrowLeft";
  switch (key) {
    case forward:
      return (current + 1) % count;
    case backward:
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
 * Id scheme shared with the switch container, which passes the RAW block id as `base` (the
 * `id` prop of `Tabs`) and the raw item id. All escaping happens here:
 *   tab list  `choiceListId(base)`            = esc(base)
 *   tab       `choiceTabId(base, x)`          = esc(base)_tab_esc(x)
 *   panel     `choicePanelId(base, x)`        = esc(base)_panel_esc(x)
 * Only the SELECTED tab gets `aria-controls={choicePanelId(base, x)}` (the switch renders just
 * the selected panel), and the container renders that panel as
 * `role="tabpanel" id={choicePanelId(base, x)} aria-labelledby={choiceTabId(base, x)}`.
 *
 * `esc` is injective: every UTF-8 byte of a character outside [A-Za-z0-9-] becomes `%XX`
 * ("%", "_" and whitespace included). Its output therefore never contains "_", so the "_tab_" /
 * "_panel_" separators cannot be forged by a base or item id: ('a', 'b-tab-c') and
 * ('a-tab-b', 'c') give different ids, and 'a b' / 'a_b' never share one. Ids may contain "%".
 */
const encoder = new TextEncoder();
export function escapeIdPart(raw: string): string {
  let out = "";
  for (const ch of raw) {
    if (/[A-Za-z0-9-]/.test(ch)) out += ch;
    else
      for (const byte of encoder.encode(ch))
        out += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}
export const choiceListId = (base: string): string => escapeIdPart(base);
export const choiceTabId = (base: string, itemId: string): string =>
  `${escapeIdPart(base)}_tab_${escapeIdPart(itemId)}`;
export const choicePanelId = (base: string, itemId: string): string =>
  `${escapeIdPart(base)}_panel_${escapeIdPart(itemId)}`;
