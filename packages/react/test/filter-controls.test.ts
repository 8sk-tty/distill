/** The plain logic behind the filter controls (the bun tests have no DOM). */
import { describe, expect, test } from "bun:test";
import { draftAfterLeave, rangeEdit } from "../src/filters/date-range.tsx";
import { createDebouncer, SEARCH_DEBOUNCE_MS, searchText } from "../src/filters/search.tsx";

function fakeTimers() {
  let now = 0;
  let lastId = 0;
  const tasks = new Map<number, { at: number; run: () => void }>();
  return {
    timers: {
      set(run: () => void, ms: number): unknown {
        tasks.set(++lastId, { at: now + ms, run });
        return lastId;
      },
      clear(id: unknown): void {
        tasks.delete(id as number);
      },
    },
    advance(ms: number): void {
      now += ms;
      for (const [id, task] of tasks) {
        if (task.at > now) continue;
        tasks.delete(id);
        task.run();
      }
    },
  };
}

function setup() {
  const clock = fakeTimers();
  const sent: string[] = [];
  const debouncer = createDebouncer((v: string) => sent.push(v), 300, clock.timers);
  return { clock, sent, debouncer };
}

describe("search debounce", () => {
  test("sends only the last value, after the input has been quiet", () => {
    const { clock, sent, debouncer } = setup();
    debouncer.push("w");
    clock.advance(299);
    debouncer.push("wi");
    clock.advance(299);
    expect(sent).toEqual([]);
    clock.advance(1);
    expect(sent).toEqual(["wi"]);
    clock.advance(1000);
    expect(sent).toEqual(["wi"]);
  });
  test("flush sends a pending value at once, and only once", () => {
    const { clock, sent, debouncer } = setup();
    debouncer.flush();
    debouncer.push("a");
    debouncer.flush();
    debouncer.flush();
    clock.advance(1000);
    expect(sent).toEqual(["a"]);
  });
  test("cancel drops the pending value", () => {
    const { clock, sent, debouncer } = setup();
    debouncer.push("a");
    debouncer.cancel();
    debouncer.flush();
    clock.advance(1000);
    expect(sent).toEqual([]);
  });
  test("waits a noticeable but short time", () => {
    expect(SEARCH_DEBOUNCE_MS).toBeGreaterThanOrEqual(150);
    expect(SEARCH_DEBOUNCE_MS).toBeLessThanOrEqual(500);
  });
});

describe("search text typed or pasted into the box", () => {
  test("stays within what the value check accepts", () => {
    expect(searchText("a\tb\u0000c\u0085")).toBe("abc");
    expect(searchText("x\ud800y\udc00")).toBe("xy");
    expect(searchText("𠮷".repeat(201))).toBe("𠮷".repeat(200));
    expect(searchText(" a 😀 ")).toBe(" a 😀 ");
  });
});

describe("date range edits", () => {
  test("an empty end is left out", () => {
    expect(rangeEdit("2026-01-01", "")).toEqual({
      disordered: false,
      value: { from: "2026-01-01" },
    });
    expect(rangeEdit("", "2026-01-31")).toEqual({
      disordered: false,
      value: { to: "2026-01-31" },
    });
    expect(rangeEdit("", "")).toEqual({ disordered: false, value: {} });
  });
  test("from after to is not sent", () => {
    expect(rangeEdit("2026-02-01", "2026-01-01")).toEqual({ disordered: true });
    expect(rangeEdit("2026-01-01", "2026-01-01").disordered).toBe(false);
  });
  test("a year that is still being typed is not sent", () => {
    expect(rangeEdit("0202-01-01", "")).toEqual({ disordered: false });
    expect(rangeEdit("2026-01-01", "0002-01-31")).toEqual({ disordered: false });
  });
  // `state` and `defaultValue` may hold a year below 1000
  test("an end that is already applied does not block the other one", () => {
    const applied = { from: "0999-01-01", to: "" };
    expect(rangeEdit("0999-01-01", "2025-05-01", applied)).toEqual({
      disordered: false,
      value: { from: "0999-01-01", to: "2025-05-01" },
    });
    expect(rangeEdit("2024-01-01", "0999-12-31", { from: "", to: "0999-12-31" })).toEqual({
      disordered: true,
    });
  });
  test("an end the user changed still needs a whole year", () => {
    const applied = { from: "0999-01-01", to: "" };
    expect(rangeEdit("0998-01-01", "", applied)).toEqual({ disordered: false });
    expect(rangeEdit("0999-01-01", "0202-05-01", applied)).toEqual({ disordered: false });
  });
});

describe("what the date inputs show once the focus has left", () => {
  const applied = { from: "2025-04-01", to: "" };
  test("a half-typed year gives way to the applied range", () => {
    expect(draftAfterLeave({ from: "2025-04-01", to: "0202-05-01" }, applied)).toEqual(applied);
  });
  test("an edit that was sent but not taken over gives way too", () => {
    expect(draftAfterLeave({ from: "2025-04-01", to: "2025-05-01" }, applied)).toEqual(applied);
  });
  test("a start after the end stays, next to its error", () => {
    const draft = { from: "2025-04-01", to: "2024-01-01" };
    expect(draftAfterLeave(draft, applied)).toEqual(draft);
  });
});
