// `internal/origin.ts`: which `imageOrigins` entries are valid, and whether an image `src` may be drawn
// (m3.md §3.6, strategy A-2). The rule is the whole security boundary for remote images, so every
// way of writing the same origin differently, and every way of sneaking another host in, is listed here.
import { describe, expect, test } from "bun:test";
import { checkImageSrc, parseImageOrigins } from "../src/internal/origin.ts";

const DATA = "data:image/png;base64,iVBORw0KGgo=";

describe("parseImageOrigins: which entries are valid", () => {
  test("a plain https origin is valid; the stored form is `new URL(entry).origin`", () => {
    expect([...parseImageOrigins(["https://cdn.example.com"]).origins]).toEqual([
      "https://cdn.example.com",
    ]);
  });

  test("a single trailing slash is the same origin", () => {
    expect(parseImageOrigins(["https://cdn.example.com/"]).invalid).toEqual([]);
  });

  test("an upper-case host and the default port are normalised by the URL parser", () => {
    const { origins } = parseImageOrigins(["https://CDN.Example.COM:443"]);
    expect([...origins]).toEqual(["https://cdn.example.com"]);
  });

  test("a non-default port is part of the origin", () => {
    expect([...parseImageOrigins(["https://cdn.example.com:8443"]).origins]).toEqual([
      "https://cdn.example.com:8443",
    ]);
  });

  test.each([
    ["http scheme", "http://cdn.example.com"],
    ["userinfo", "https://user:pw@cdn.example.com"],
    ["user without password", "https://user@cdn.example.com"],
    ["a path", "https://cdn.example.com/images"],
    ["a query", "https://cdn.example.com/?a=1"],
    ["an empty query (a bare ?)", "https://cdn.example.com/?"],
    ["a hash", "https://cdn.example.com/#x"],
    ["an empty hash (a bare #)", "https://cdn.example.com/#"],
    ["a trailing dot in the host", "https://cdn.example.com."],
    ["not a URL", "cdn.example.com"],
    ["an empty string", ""],
    ["a data URI", DATA],
    ["a wildcard", "https://*.example.com"],
  ])("%s is invalid and ignored", (_name, entry) => {
    const parsed = parseImageOrigins([entry]);
    expect(parsed.origins.size).toBe(0);
    expect(parsed.invalid).toEqual([entry]);
  });

  test("valid entries are kept when others are invalid", () => {
    const parsed = parseImageOrigins(["https://a.example.com", "http://b.example.com"]);
    expect([...parsed.origins]).toEqual(["https://a.example.com"]);
    expect(parsed.invalid).toEqual(["http://b.example.com"]);
  });

  test("no entries (the default) is an empty set", () => {
    const parsed = parseImageOrigins([]);
    expect(parsed.origins.size).toBe(0);
    expect(parsed.invalid).toEqual([]);
  });
});

describe("checkImageSrc", () => {
  const origins = parseImageOrigins(["https://cdn.example.com"]).origins;

  test.each(["png", "jpeg", "webp", "gif"])(
    "a base64 %s data URI is drawn without an allow list",
    (kind) => {
      expect(checkImageSrc(`data:image/${kind};base64,AAAA`, new Set())).toBe("data");
    },
  );

  test("an SVG data URI is blocked", () => {
    expect(checkImageSrc("data:image/svg+xml;base64,AAAA", origins)).toBe("blocked");
  });

  test("a data URI that is not an image is blocked", () => {
    expect(checkImageSrc("data:text/html;base64,AAAA", origins)).toBe("blocked");
  });

  test("an https URL on an allowed origin is allowed", () => {
    expect(checkImageSrc("https://cdn.example.com/a/b.png?x=1#y", origins)).toBe("allowed");
  });

  test("the host is compared lower-case", () => {
    expect(checkImageSrc("https://CDN.EXAMPLE.com/a.png", origins)).toBe("allowed");
  });

  test("the default port written out is the same origin", () => {
    expect(checkImageSrc("https://cdn.example.com:443/a.png", origins)).toBe("allowed");
  });

  test("another port is another origin", () => {
    expect(checkImageSrc("https://cdn.example.com:8443/a.png", origins)).toBe("blocked");
  });

  test("an origin that is not on the list is blocked (and an empty list blocks every https URL)", () => {
    expect(checkImageSrc("https://evil.example.net/a.png", origins)).toBe("blocked");
    expect(checkImageSrc("https://cdn.example.com/a.png", new Set())).toBe("blocked");
  });

  test("a subdomain or a parent domain is not the allowed origin", () => {
    expect(checkImageSrc("https://x.cdn.example.com/a.png", origins)).toBe("blocked");
    expect(checkImageSrc("https://example.com/a.png", origins)).toBe("blocked");
  });

  test("a host that only starts with the allowed host is blocked", () => {
    expect(checkImageSrc("https://cdn.example.com.evil.net/a.png", origins)).toBe("blocked");
  });

  test("userinfo is rejected even when the host would match", () => {
    expect(checkImageSrc("https://user:pw@cdn.example.com/a.png", origins)).toBe("blocked");
    expect(checkImageSrc("https://cdn.example.com@evil.net/a.png", origins)).toBe("blocked");
  });

  test("a backslash trick resolves the way the browser resolves it: to the real host", () => {
    // WHATWG URL reads `\` as `/` in https, so the host here is cdn.example.com (allowed) and the
    // `@evil.net` part is a path. It is drawn from the allowed host, never from evil.net.
    expect(checkImageSrc("https://cdn.example.com\\@evil.net/a.png", origins)).toBe("allowed");
    expect(checkImageSrc("https://evil.net\\@cdn.example.com/a.png", origins)).toBe("blocked");
  });

  test("a trailing dot in the host is rejected", () => {
    expect(checkImageSrc("https://cdn.example.com./a.png", origins)).toBe("blocked");
    expect(checkImageSrc("https://cdn.example.com./a.png", parseImageOrigins([]).origins)).toBe(
      "blocked",
    );
  });

  test("http, protocol-relative, relative and script URLs are blocked", () => {
    for (const src of [
      "http://cdn.example.com/a.png",
      "//cdn.example.com/a.png",
      "/a.png",
      "a.png",
      "javascript:alert(1)",
      "blob:https://cdn.example.com/1",
      "",
    ])
      expect(checkImageSrc(src, origins)).toBe("blocked");
  });

  test("a path entry never widens the list: the entry is ignored, so its host stays blocked", () => {
    const only = parseImageOrigins(["https://cdn.example.com/images"]).origins;
    expect(checkImageSrc("https://cdn.example.com/images/a.png", only)).toBe("blocked");
  });
});
