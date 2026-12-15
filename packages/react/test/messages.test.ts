// `messages` prop merge (design m3.md 3.2, T1): non-empty string values overlay the locale's messages; anything
// else (not a string, or the empty string) is ignored with `message_invalid`; unknown keys never get in; the result
// is text, never HTML.
import { describe, expect, test } from "bun:test";
import { getMessages } from "../src/i18n/index.ts";
import { mergeMessages } from "../src/i18n/merge.ts";
import type { Messages } from "../src/i18n/messages-type.ts";

const ja = getMessages("ja");
const en = getMessages("en");

describe("mergeMessages", () => {
  test("no overrides: the base object comes back as it is", () => {
    const r = mergeMessages(ja, undefined);
    expect(r.messages).toBe(ja);
    expect(r.diagnostics).toEqual([]);
    expect(mergeMessages(en, {}).messages).toEqual(en);
  });

  test("string values replace the locale's messages; the rest is untouched", () => {
    const r = mergeMessages(en, { retry: "Try again", empty: "Nothing here" });
    expect(r.messages.retry).toBe("Try again");
    expect(r.messages.empty).toBe("Nothing here");
    expect(r.messages.loading).toBe(en.loading);
    expect(r.diagnostics).toEqual([]);
  });

  test("the base object is never mutated", () => {
    const before = { ...en };
    mergeMessages(en, { retry: "x" });
    expect(en).toEqual(before);
  });

  test("a {count} placeholder survives for the formatter", () => {
    const r = mergeMessages(ja, { omittedRows: "さらに {count} 行" });
    expect(r.messages.omittedRows).toBe("さらに {count} 行");
  });

  test.each([
    ["a number", 5],
    ["null", null],
    ["an object", { text: "x" }],
    ["an array", ["x"]],
    ["a boolean", true],
    ["undefined", undefined],
  ])("%s is ignored with message_invalid and the base value stays", (_name, value) => {
    const r = mergeMessages(en, { retry: value as never });
    expect(r.messages.retry).toBe(en.retry);
    if (value === undefined) return; // an absent key is not an error
    expect(r.diagnostics.map((d) => d.code)).toEqual(["message_invalid"]);
    expect(r.diagnostics[0]!.severity).toBe("warning");
    expect(r.diagnostics[0]!.path).toEqual(["props", "messages", "retry"]);
  });

  test("one diagnostic per bad key, valid keys in the same object still apply", () => {
    const r = mergeMessages(en, { retry: 1, empty: "None", loading: {} } as never);
    expect(r.messages.empty).toBe("None");
    expect(r.messages.retry).toBe(en.retry);
    expect(r.messages.loading).toBe(en.loading);
    expect(r.diagnostics.map((d) => d.path[2])).toEqual(["retry", "loading"]);
  });

  test("an empty string override is invalid like any other bad value: the base message stays, message_invalid", () => {
    const r = mergeMessages(en, { retry: "", empty: "None" });
    expect(r.messages.retry).toBe(en.retry);
    expect(r.messages.empty).toBe("None");
    expect(r.diagnostics).toHaveLength(1);
    expect(r.diagnostics[0]!.code).toBe("message_invalid");
    expect(r.diagnostics[0]!.path).toEqual(["props", "messages", "retry"]);
  });

  test("an empty string alone changes nothing: the base object comes back", () => {
    const r = mergeMessages(en, { retry: "" });
    expect(r.messages).toBe(en);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["message_invalid"]);
  });

  test("keys that are not messages are dropped, including prototype keys", () => {
    const evil = JSON.parse('{"__proto__": {"polluted": "yes"}, "constructor": "x", "nope": "y"}');
    const r = mergeMessages(en, evil);
    expect((r.messages as unknown as Record<string, unknown>).nope).toBeUndefined();
    expect(Object.getPrototypeOf(r.messages)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(r.messages).sort()).toEqual(Object.keys(en).sort());
  });

  test("a non-object `messages` prop is ignored", () => {
    for (const bad of ["text", 5, ["a"], true]) {
      const r = mergeMessages(en, bad as never);
      expect(r.messages).toEqual(en);
    }
  });

  test("markup in a message stays a string (the UI renders it as text)", () => {
    const r = mergeMessages(en, { retry: "<img src=x onerror=alert(1)>" });
    expect(typeof r.messages.retry).toBe("string");
    expect(r.messages.retry).toBe("<img src=x onerror=alert(1)>");
  });

  test("ja and en have the same keys, so an overlay works the same in both", () => {
    const keys = (m: Messages) => Object.keys(m).sort();
    expect(keys(ja)).toEqual(keys(en));
  });
});
