/**
 * The runtime stylesheet for page numbers and margin text (ADR 0002 D-4, ADR 0003 amendment).
 *
 * SECURITY BOUNDARY. The result is injected into a <style> element as is. Only two values vary:
 * the page name, made by `pageNames`, and document text, which goes through `cssString`. Neither
 * can produce `<`, a quote, a brace, a semicolon or a line break. Add nothing else to the template.
 *
 * It is outside `@layer distill` on purpose: a host's unlayered `@page` rule would beat a layered
 * one. It holds only `@page` rules under this instance's page names (restating size and margin, so a
 * host's `@page { margin: 0 }` cannot remove the room for the numbers) and selectors gated on
 * `html[data-distill-printing]`.
 */
import { PAGE } from "../../internal/geometry.ts";

/**
 * A CSS string literal that reads back as `text`. Only ASCII letters, digits and spaces stay;
 * every other code point becomes `\HEX ` (the space ends the escape). NUL and lone surrogates,
 * which CSS cannot hold, become U+FFFD.
 */
export function cssString(text: string): string {
  let out = "";
  for (const char of text) {
    if (/^[A-Za-z0-9 ]$/.test(char)) {
      out += char;
      continue;
    }
    const code = char.codePointAt(0)!;
    const lost = code === 0 || (code >= 0xd800 && code <= 0xdfff);
    out += `\\${(lost ? 0xfffd : code).toString(16).toUpperCase()} `;
  }
  return `"${out}"`;
}

/**
 * This instance's page names, from React's `useId()` (`:r0:`, `«r0»`: not CSS identifiers).
 * Every character that is not a letter or digit, `_` included, becomes `_hex_`, so two ids never
 * give one name, and the `-cover` suffix cannot collide.
 */
export function pageNames(reactId: string): { body: string; cover: string } {
  const id = Array.from(reactId, (char) =>
    /^[A-Za-z0-9]$/.test(char) ? char : `_${char.codePointAt(0)!.toString(16)}_`,
  ).join("");
  return { body: `distill-${id}`, cover: `distill-${id}-cover` };
}

const A4 = `size: ${PAGE.widthMm}mm ${PAGE.heightMm}mm;
  margin: ${PAGE.marginMm}mm;`;
// A margin box does not inherit from the document, so it sets its own type and colour.
const TEXT = "font: 9pt sans-serif; color: #555;";

/**
 * `n / N` bottom right and the confidentiality bottom left on every page of this renderer's print
 * tree, except its cover. The tree is found through the <style> element itself, which must be a
 * direct child of `.ds-root` and carry `data-distill-page-scope={pageNames(reactId).body}`.
 */
export function pageStyle({
  reactId,
  confidentiality,
}: {
  reactId: string;
  confidentiality?: string | undefined;
}): string {
  const names = pageNames(reactId);
  const boxes: [name: string, content: string][] = [
    ["@bottom-right", 'counter(page) " / " counter(pages)'],
  ];
  if (confidentiality) boxes.push(["@bottom-left", cssString(confidentiality)]);
  const used = boxes.map(([name, content]) => `  ${name} { content: ${content}; ${TEXT} }`);
  const emptied = boxes.map(([name]) => `  ${name} { content: none; }`);
  return `@page ${names.body} {
  ${A4}
${used.join("\n")}
}
@page ${names.cover} {
  ${A4}
${emptied.join("\n")}
}
@media print {
  html[data-distill-printing] .ds-root:has(> style[data-distill-page-scope="${names.body}"]) { page: ${names.body}; }
  html[data-distill-printing] [data-distill-cover="${names.body}"] { page: ${names.cover}; }
}
`;
}
