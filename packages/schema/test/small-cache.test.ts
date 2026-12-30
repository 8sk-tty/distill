import { describe, expect, test } from "bun:test";
import { collatorFor } from "../src/internal.ts";
import { CACHE_MAX, remember } from "../src/small-cache.ts";

describe("the caches of Intl objects are bounded", () => {
  test("the entry kept first goes when the cache is full", () => {
    const cache = new Map<string, number>();
    for (let i = 0; i <= CACHE_MAX; i++) expect(remember(cache, `k${i}`, i)).toBe(i);
    expect(cache.size).toBe(CACHE_MAX);
    expect(cache.has("k0")).toBe(false);
    expect(cache.has("k1")).toBe(true);
    // Writing a key that is there takes nobody's place.
    remember(cache, "k1", -1);
    expect(cache.size).toBe(CACHE_MAX);
    expect(cache.get("k2")).toBe(2);
  });

  test("a collator is kept, and is built again after many other locales", () => {
    const first = collatorFor("ja-JP");
    expect(collatorFor("ja-JP")).toBe(first);
    for (let i = 0; i < CACHE_MAX; i++) collatorFor(`en-x-a${i}`);
    expect(collatorFor("ja-JP")).not.toBe(first);
    expect(collatorFor("ja-JP").compare("あ", "い")).toBe(first.compare("あ", "い"));
  });

  test("a locale that Intl refuses takes no place: it gets the default collator", () => {
    const kept = collatorFor("ja-JP");
    for (let i = 0; i < CACHE_MAX * 2; i++)
      expect(collatorFor(`not a locale ${i}`)).toBe(collatorFor(undefined));
    expect(collatorFor("ja-JP")).toBe(kept);
  });
});
