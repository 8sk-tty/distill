/**
 * The runtime stylesheet for the slide page size (m4.md 3.6, ADR 0003 amendment). `@page` cannot
 * live in styles.css: inside a layer it loses to a host's `@page { size: A4 }`. `!important` because Chromium otherwise
 * takes the later of two `@page` rules, named or not, so a host rule after the renderer in the document would win.
 *
 * SECURITY BOUNDARY, as page-style.ts: the result is injected into a <style> element as is. The only
 * value that varies is the page name, escaped by `pageNames`. Add nothing else to the template.
 *
 * One name per print tree (slides/print): its slide elements take the page by an inline `style={{ page: name }}`.
 */
import { pageNames } from "./page-style.ts";

/** `distill-slide-<id>`: `-` never survives the escape of an id, so no report page name can match. */
export function slidePageName(reactId: string): string {
  return `distill-slide-${pageNames(reactId).body.slice("distill-".length)}`;
}

export function slidePageStyle(reactId: string): string {
  return `@page ${slidePageName(reactId)} {
  size: 1280px 720px !important;
  margin: 0 !important;
}
`;
}
