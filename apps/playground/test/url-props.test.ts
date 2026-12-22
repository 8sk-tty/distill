// URL -> Renderer props for the e2e page (apps/playground/src/e2e/main.tsx). Unknown values are ignored, so a typo
// in a spec URL gives the Renderer its default instead of a half-parsed value.
import { describe, expect, test } from "bun:test";
import { controlledProps, NO_STATE, readUrlProps } from "../src/e2e/url-props.ts";

describe("readUrlProps: nothing in the URL", () => {
  test("empty search gives no props and the host defaults", () => {
    expect(readUrlProps("")).toEqual({
      props: {},
      cursor: null,
      editFail: false,
      editDelayMs: 0,
    });
  });

  test("parameters the page already reads are not touched", () => {
    expect(
      readUrlProps("?sample=clean/kpi-dashboard&mode=report&width=390&theme=shadcn").props,
    ).toEqual({});
  });
});

describe("readUrlProps: enum props", () => {
  test("palette, colorScheme, dir and density pass through", () => {
    expect(readUrlProps("?palette=default&colorScheme=dark&dir=rtl&density=compact").props).toEqual(
      {
        palette: "default",
        colorScheme: "dark",
        dir: "rtl",
        density: "compact",
      },
    );
  });

  test.each([
    ["colorScheme", "light"],
    ["colorScheme", "auto"],
    ["dir", "ltr"],
    ["dir", "auto"],
    ["density", "comfortable"],
  ] as const)("%s=%s is accepted", (key, value) => {
    expect(readUrlProps(`?${key}=${value}`).props).toEqual({ [key]: value });
  });

  test.each([
    "palette=neon",
    "palette=",
    "palette=Default",
    "colorScheme=sepia",
    "colorScheme=DARK",
    "dir=up",
    "density=tight",
    "density=",
  ])("%s is ignored", (pair) => {
    expect(readUrlProps(`?${pair}`).props).toEqual({});
  });

  test("an unknown value does not hide a known one next to it", () => {
    expect(readUrlProps("?dir=sideways&density=compact").props).toEqual({ density: "compact" });
  });
});

describe("readUrlProps: flags", () => {
  test("editable=1 and reviewBadge=1 turn the props on", () => {
    expect(readUrlProps("?editable=1&reviewBadge=1").props).toEqual({
      editable: true,
      reviewBadge: true,
    });
  });

  test.each(["0", "", "true", "yes", "2"])("editable=%p is off", (v) => {
    expect(readUrlProps(`?editable=${v}&reviewBadge=${v}`).props).toEqual({});
  });
});

describe("readUrlProps: host flags (edit and cursor)", () => {
  test("editFail=1 and editDelayMs", () => {
    const r = readUrlProps("?editable=1&editFail=1&editDelayMs=250");
    expect(r.editFail).toBe(true);
    expect(r.editDelayMs).toBe(250);
  });

  test.each(["abc", "-5", "1.5", "", "1e3", "60001"])("editDelayMs=%p is ignored", (v) => {
    expect(readUrlProps(`?editDelayMs=${v}`).editDelayMs).toBe(0);
  });

  test("editFail needs exactly 1", () => {
    expect(readUrlProps("?editFail=true").editFail).toBe(false);
  });

  test("cursor=paged (or 1) turns the paged cursor resolver on, cursor=no-total leaves out total", () => {
    expect(readUrlProps("?cursor=paged").cursor).toBe("paged");
    expect(readUrlProps("?cursor=1").cursor).toBe("paged");
    expect(readUrlProps("?cursor=no-total").cursor).toBe("no-total");
  });

  test.each(["0", "", "on", "Paged", "NO-TOTAL"])("cursor=%p is off", (v) => {
    expect(readUrlProps(`?cursor=${v}`).cursor).toBeNull();
  });
});

describe("readUrlProps: state", () => {
  test("hiddenSeries and openSections become defaultState (the manifest props `state` maps one to one)", () => {
    const state = {
      hiddenSeries: { combo: ["cost", "revenue"] },
      openSections: { "sec-a": true, "sec-b": false },
    };
    const search = `?hiddenSeries=${encodeURIComponent(JSON.stringify(state.hiddenSeries))}&openSections=${encodeURIComponent(JSON.stringify(state.openSections))}`;
    expect(readUrlProps(search).props).toEqual({ defaultState: state });
  });

  test("one of the two is enough", () => {
    expect(readUrlProps(`?openSections=${encodeURIComponent('{"a":true}')}`).props).toEqual({
      defaultState: { openSections: { a: true } },
    });
  });

  test.each([
    ["not JSON", "{oops"],
    ["an array", "[1]"],
    ["null", "null"],
    ["a string", '"a"'],
    ["empty", ""],
  ])("hiddenSeries and openSections that are %s are ignored", (_name, raw) => {
    const e = encodeURIComponent(raw);
    expect(readUrlProps(`?hiddenSeries=${e}&openSections=${e}`).props).toEqual({});
  });

  test("entries of the wrong shape are dropped, the rest stay", () => {
    const hidden = encodeURIComponent(
      '{"ok":["a"],"num":[1],"str":"a","mixed":["a",2],"empty":[]}',
    );
    const open = encodeURIComponent('{"yes":true,"no":false,"one":1,"s":"true","n":null}');
    expect(readUrlProps(`?hiddenSeries=${hidden}&openSections=${open}`).props).toEqual({
      defaultState: {
        hiddenSeries: { ok: ["a"], empty: [] },
        openSections: { yes: true, no: false },
      },
    });
  });

  test("a prototype key is an ordinary key", () => {
    const hidden = encodeURIComponent('{"__proto__":["a"]}');
    const { defaultState } = readUrlProps(`?hiddenSeries=${hidden}`).props;
    expect(Object.keys(defaultState?.hiddenSeries ?? {})).toEqual(["__proto__"]);
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  test("when every entry is dropped there is no defaultState", () => {
    const hidden = encodeURIComponent('{"a":[1]}');
    expect(readUrlProps(`?hiddenSeries=${hidden}`).props).toEqual({});
  });
});

describe("controlledProps: a controlled parent owns the state", () => {
  const hidden = encodeURIComponent('{"c":["a"]}');
  const open = encodeURIComponent('{"s":true}');

  test("without a defaultState the parent starts from the empty state and props pass unchanged", () => {
    const { props } = readUrlProps("?dir=rtl");
    expect(controlledProps(props)).toEqual({ props: { dir: "rtl" }, initialState: NO_STATE });
  });

  test("the URL's defaultState seeds the parent's state and is not passed as a prop", () => {
    const { props } = readUrlProps(`?dir=rtl&hiddenSeries=${hidden}&openSections=${open}`);
    const out = controlledProps(props);
    expect(out.initialState).toEqual({
      switch: {},
      sort: {},
      hiddenSeries: { c: ["a"] },
      openSections: { s: true },
    });
    expect("defaultState" in out.props).toBe(false);
    expect(out.props).toEqual({ dir: "rtl" });
  });

  test("the input props are not changed", () => {
    const { props } = readUrlProps(`?hiddenSeries=${hidden}`);
    controlledProps(props);
    expect(props.defaultState).toEqual({ hiddenSeries: { c: ["a"] } });
  });
});

describe("readUrlProps: pagePreview", () => {
  test("pagePreview=1 turns the prop on", () => {
    expect(readUrlProps("?pagePreview=1").props).toEqual({ pagePreview: true });
  });

  test.each(["0", "", "true"])("pagePreview=%p is off", (v) => {
    expect(readUrlProps(`?pagePreview=${v}`).props).toEqual({});
  });
});
