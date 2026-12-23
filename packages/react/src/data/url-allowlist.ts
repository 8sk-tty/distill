// `allowedUrls` (design v1/m5.md 3.6, assumptions A-4 and A-5). The URL of a document is not trusted:
// the `href` of the parsed URL is judged and that same string is what `urlHandler` gets. Anything that
// cannot be parsed, or that browsers parse differently, is refused.
import { isProduction } from "./initial.ts";

export type UrlMatch = { allowed: true; href: string } | { allowed: false };

const DENIED: UrlMatch = { allowed: false };

/**
 * The usable form of a prefix, or nothing for one that is ignored. The extra checks (A-4) read the
 * string as written: the parser would already have resolved `..` to a wider prefix.
 */
function parsePrefix(prefix: unknown): URL | undefined {
  if (typeof prefix !== "string") return undefined;
  // as the URL parser reads it: no tabs or newlines, no outer spaces, "\" is "/" (http and https)
  const text = prefix
    .replace(/[\t\n\r]/g, "")
    .trim()
    .replaceAll("\\", "/");
  if (text.includes("?") || text.includes("#")) return undefined;
  const [, authority = "", path = ""] = /^[^:]*:\/*([^/]*)(.*)/.exec(text) ?? [];
  if (authority.includes("@")) return undefined;
  if (path.split("/").some((segment) => /^(?:\.|%2e){1,2}$/i.test(segment))) return undefined;
  try {
    return new URL(prefix);
  } catch {
    return undefined;
  }
}

/** The entries of `allowedUrls` that are ignored. */
export function invalidPrefixes(allowedUrls: readonly string[]): string[] {
  return allowedUrls.filter((prefix) => !parsePrefix(prefix));
}

export function matchUrl(url: string, allowedUrls: readonly string[] = []): UrlMatch {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return DENIED;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return DENIED;
  if (u.username !== "" || u.password !== "") return DENIED;
  if (/%2f|%5c/i.test(u.pathname)) return DENIED;
  if (u.hostname.endsWith(".")) return DENIED;
  // engines disagree on other host characters and on "|" in a path (S13)
  if (!/^(?:[a-z0-9_.-]+|\[[0-9a-f:.]+\])$/.test(u.hostname)) return DENIED;
  if (/\||%7c/i.test(u.pathname)) return DENIED;
  for (const prefix of allowedUrls) {
    const p = parsePrefix(prefix);
    // the protocol is compared too, so http is allowed only by an http prefix
    if (!p || u.protocol !== p.protocol || u.hostname !== p.hostname || u.port !== p.port) continue;
    const directory = p.pathname.endsWith("/");
    if (directory ? u.pathname.startsWith(p.pathname) : u.pathname === p.pathname)
      return { allowed: true, href: u.href };
  }
  return DENIED;
}

const warned = new Set<string>();

/** One development warning per ignored entry. */
export function warnInvalidPrefixes(allowedUrls: readonly string[]): void {
  if (isProduction()) return;
  for (const entry of invalidPrefixes(allowedUrls)) {
    if (warned.has(entry)) continue;
    warned.add(entry);
    console.warn(
      `[distill] allowedUrls: ignored ${JSON.stringify(entry)}. An entry must be an http(s) URL without userinfo, query, hash or "." / ".." segments.`,
    );
  }
}
