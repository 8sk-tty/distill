/**
 * Link allow-list of the markdown block (design ch.4: "リンクは http / https / mailto のみ").
 *
 * An allow-list, not a deny-list: after trimming, the URL must start with one of the schemes
 * (compared case-insensitively). Everything else is rejected, which covers `javascript:`,
 * `data:`, `vbscript:`, `file:`, protocol-relative (`//host`), relative (`/path`, `./x`, `#id`)
 * and empty URLs. A URL with control characters inside the scheme (`java\tscript:`) does not
 * match either, so no browser normalisation can turn a rejected URL into an allowed one.
 */
const ALLOWED_SCHEME = /^(?:https?|mailto):/i;

export function isAllowedHref(href: unknown): href is string {
  return typeof href === "string" && ALLOWED_SCHEME.test(href.trim());
}

/** http / https only: the links that open in a new tab (mailto: does not). */
export function isWebHref(href: string): boolean {
  return /^https?:/i.test(href.trim());
}
