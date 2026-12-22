/**
 * The runtime stylesheet for the slide page size (m4.md 3.6, ADR 0003 amendment). `@page` cannot
 * live in styles.css: inside a layer it loses to a host's `@page { size: A4 }`.
 *
 * SECURITY BOUNDARY, as page-style.ts: the result is injected into a <style> element as is. The only
 * value that varies is the page name, escaped by `pageNames`. Add nothing else to the template.
 *
 * Each slide element takes the page by an inline `style={{ page: slidePageName(useId()) }}`.
 */
import { pageNames } from "./page-style.ts";

/** `distill-slide-<id>`: `-` never survives the escape of an id, so no report page name can match. */
export function slidePageName(reactId: string): string {
  return `distill-slide-${pageNames(reactId).body.slice("distill-".length)}`;
}

export function slidePageStyle(reactId: string): string {
  return `@page ${slidePageName(reactId)} {
  size: 1280px 720px;
  margin: 0;
}
`;
}
