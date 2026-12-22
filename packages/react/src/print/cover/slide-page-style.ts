/**
 * The runtime stylesheet for the slide page size (m4.md 3.6, ADR 0003 amendment). `@page` cannot
 * live in styles.css: inside a layer it loses to a host's `@page { size: A4 }`. `!important` because Chromium otherwise
 * takes the later of two `@page` rules, named or not, so a host rule after the renderer in the document would win.
 *
 * SECURITY BOUNDARY, as page-style.ts: the result is injected into a <style> element as is. The only
 * value that varies is the page name, escaped by `pageNames`; the selectors are constants plus that name. Add nothing
 * else to the template.
 *
 * One name per print tree (slides/print): its slide elements take the page by an inline `style={{ page: name }}`,
 * and the <style> element carries it in `SLIDE_SHEET_ATTR` for the two selectors:
 *  - the root takes the page too, so the filter summary and the `minRenderer` banner, drawn outside the slides,
 *    are on a slide page and not on a page of the host's size;
 *  - under print, the root and every ancestor of the tree lose their margin and padding, which would push a 720px
 *    slide over its page. This reaches the host's `html`, `body` and wrappers, only while a slide tree is in print.
 */
import { pageNames } from "./page-style.ts";

/** `distill-slide-<id>`: `-` never survives the escape of an id, so no report page name can match. */
export function slidePageName(reactId: string): string {
  return `distill-slide-${pageNames(reactId).body.slice("distill-".length)}`;
}

/** On the <style> element of a print tree; the value is its page name. */
export const SLIDE_SHEET_ATTR = "data-distill-slide-sheet";

export function slidePageStyle(reactId: string): string {
  const name = slidePageName(reactId);
  const sheet = `style[${SLIDE_SHEET_ATTR}="${name}"]`;
  return `@page ${name} {
  size: 1280px 720px !important;
  margin: 0 !important;
}
.ds-root:has(> [data-distill-slides] > ${sheet}) {
  page: ${name};
}
@media print {
  :is(html, body, body *):has(${sheet}) {
    margin: 0 !important;
    padding: 0 !important;
  }
}
`;
}
