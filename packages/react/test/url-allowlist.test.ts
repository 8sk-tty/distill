// The `allowedUrls` matcher (design v1/m5.md 3.6). The fixture is the S13 spike's 107 cases, with the
// `spec-gap` cases flipped as assumption A-4 decides (prefixes with userinfo, "?", "#" or dot segments
// are ignored). The same fixture runs in Chromium and WebKit (e2e `url-allowlist.spec.ts`).
import { describe, expect, test } from "bun:test";
import { invalidPrefixes, matchUrl } from "../src/data/url-allowlist.ts";
import cases from "./fixtures/url-allowlist.json" with { type: "json" };

describe("matchUrl (fixture)", () => {
  test("has every case of the spike", () => {
    expect(cases.length).toBe(107);
  });

  test.each(cases.map((c) => [c.group, c.url, c.allowedUrls, c.expect] as const))(
    "%s: %s against %j → %s",
    (_group, url, allowedUrls, expected) => {
      expect(matchUrl(url, allowedUrls).allowed).toBe(expected === "allow");
    },
  );

  test("an allowed URL comes back as the parsed href that was judged", () => {
    expect(matchUrl("HTTPS://Example.com:443/api/a/../b", ["https://example.com/api/"])).toEqual({
      allowed: true,
      href: "https://example.com/api/b",
    });
  });

  test("the default (no prefixes) refuses everything", () => {
    expect(matchUrl("https://example.com/x", []).allowed).toBe(false);
  });
});

describe("invalidPrefixes", () => {
  test("names the prefixes that are ignored", () => {
    const bad = [
      "not a url",
      "https://user:pw@example.com/api/",
      "https://@example.com/api/",
      "https://example.com/api/?t=1",
      "https://example.com/api/#f",
      "https://example.com/api/../",
      "https://example.com/api/%2E%2e/",
      "https://example.com/api/.\t./",
      "https://example.com\\api\\..\\",
    ];
    expect(invalidPrefixes([...bad, "https://example.com/api/", "https://example.com/a"])).toEqual(
      bad,
    );
  });
});
