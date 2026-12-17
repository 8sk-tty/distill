/**
 * Which images the `image` block may draw (m3.md §3.6, strategy A-2). The `imageOrigins` prop is the
 * only way a remote image gets onto the page, so the rule is written once, here, on parsed URLs:
 *
 * - A base64 `data:image/(png|jpeg|webp|gif)` URI is always drawn (no request is made).
 * - An `https:` URL is drawn only when `new URL(src).origin` equals the origin of a VALID entry. Both
 *   sides go through the same URL parser the browser uses for `<img src>`, so a differently written
 *   form of the same origin (upper-case host, `:443`) matches and a trick (userinfo, `\`, a longer
 *   host) cannot point the request somewhere other than the origin that was compared.
 * - Everything else is blocked: http, relative and protocol-relative URLs, SVG and non-image data URIs.
 *
 * A valid entry is `https:` with no userinfo, query or hash, the path `/` only, and a host that does
 * not end in `.` (a trailing dot is a different name for the same host, but a different origin string).
 * An invalid entry is ignored and warned about in development: it never widens the list.
 */

const DATA_IMAGE = /^data:image\/(?:png|jpeg|webp|gif);base64,/;

export interface ParsedImageOrigins {
  /** `new URL(entry).origin` of every valid entry. */
  readonly origins: ReadonlySet<string>;
  /** The entries that were ignored, as given. */
  readonly invalid: readonly string[];
}

export type ImageSrcCheck = "data" | "allowed" | "blocked";

/** The origin of a valid `imageOrigins` entry, or undefined when the entry is not valid. */
function entryOrigin(entry: string): string | undefined {
  let url: URL;
  try {
    url = new URL(entry);
  } catch {
    return undefined;
  }
  // `new URL("https://a.example?").search` is "", so a bare `?` or `#` is looked for in the text.
  if (entry.includes("?") || entry.includes("#")) return undefined;
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.pathname !== "/" ||
    url.hostname === "" ||
    url.hostname.endsWith(".") ||
    // A wildcard is not a host: the URL parser accepts `*`, but nothing here matches by pattern.
    url.hostname.includes("*")
  )
    return undefined;
  return url.origin;
}

export function parseImageOrigins(entries: readonly string[]): ParsedImageOrigins {
  const origins = new Set<string>();
  const invalid: string[] = [];
  for (const entry of entries) {
    const origin = typeof entry === "string" ? entryOrigin(entry) : undefined;
    if (origin === undefined) invalid.push(String(entry));
    else origins.add(origin);
  }
  return { origins, invalid };
}

export function checkImageSrc(src: string, origins: ReadonlySet<string>): ImageSrcCheck {
  if (DATA_IMAGE.test(src)) return "data";
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return "blocked";
  }
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.hostname.endsWith(".")
  )
    return "blocked";
  return origins.has(url.origin) ? "allowed" : "blocked";
}

const warned = new Set<string>();

/**
 * A development warning for each ignored entry, once per entry for the life of the page. Production
 * builds stay silent. The check reads the literal `process.env.NODE_ENV`, the one expression a bundler
 * (Vite, esbuild, webpack, Next) replaces with a string; it then folds to `return` and the rest is
 * dropped. A browser has no `process`, so the read sits in a `try`: where nothing replaced it the read
 * throws and the warning is shown. (A `typeof process !== "undefined" &&` guard would be false in every
 * browser bundle and keep the warning on in production.) The library's own build must leave the literal
 * alone too, or the published file has no guard at all: `tsdown.config.ts` maps it to itself, and
 * `scripts/check-dist.mjs` (run by `pnpm build`) fails when it is gone from dist.
 */
export function warnInvalidImageOrigins(invalid: readonly string[]): void {
  try {
    if (process.env.NODE_ENV === "production") return;
  } catch {
    // `process` does not exist and nothing replaced the expression: treat it as development.
  }
  for (const entry of invalid) {
    if (warned.has(entry)) continue;
    warned.add(entry);
    console.warn(
      `[distill] imageOrigins: ignored ${JSON.stringify(entry)}. An entry must be an https origin without userinfo, path, query or hash (for example "https://cdn.example.com").`,
    );
  }
}
