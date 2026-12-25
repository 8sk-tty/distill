// The helper the reference tables use to show `code` written with backticks.
import { expect, test } from "bun:test";
import { inlineParts } from "../src/data/inline-code.ts";

test("splits the parts between backticks out as code", () => {
  expect(inlineParts("既定は `dashboard`。`mode`")).toEqual([
    { code: false, text: "既定は " },
    { code: true, text: "dashboard" },
    { code: false, text: "。" },
    { code: true, text: "mode" },
  ]);
});

test("leaves text without a pair of backticks as it is", () => {
  expect(inlineParts("a ` b")).toEqual([{ code: false, text: "a ` b" }]);
  expect(inlineParts("<b>")).toEqual([{ code: false, text: "<b>" }]);
});
