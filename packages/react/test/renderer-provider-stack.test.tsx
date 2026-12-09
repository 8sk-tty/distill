// The provider stack keeps ONE element tree whether or not the document can be read, so switching
// a document between unreadable and readable (live editing) never remounts the data / readiness
// providers. A live-editing proof in a browser needs a fixture [needs fixture]; this checks the structure.
import { describe, expect, test } from "bun:test";
import {
  createElement,
  isValidElement,
  useContext,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { DataStoreOptions, RenderContextValue } from "../src/internal/contracts.ts";
import { RenderContext, useRenderContext } from "../src/renderer/context.ts";
import {
  InternalsContext,
  useInternals,
  type RendererInternals,
} from "../src/renderer/internals.ts";
import { ProviderStack } from "../src/renderer/provider-stack.tsx";

const ctx = { marker: "ctx" } as unknown as RenderContextValue;
const internals = { marker: "internals" } as unknown as RendererInternals;
const dataOptions = {
  datasets: {},
  resolvers: {},
  onResolverError() {},
  report() {},
} satisfies DataStoreOptions;
const readiness = {
  generationKey: "k",
  timeout: 1,
  rootRef: { current: null },
  onReady() {},
  onTimeout() {},
};

const stack = (c: RenderContextValue | undefined, children: ReactNode = null) =>
  ProviderStack({ ctx: c, internals, dataOptions, readiness, children });

/** The element types from the top down, following `children` while it is a single element. */
function chain(el: ReactNode): unknown[] {
  const types: unknown[] = [];
  let cur: ReactNode = el;
  while (isValidElement(cur)) {
    types.push((cur as ReactElement).type);
    cur = (cur as ReactElement<{ children?: ReactNode }>).props.children;
  }
  return types;
}

describe("provider stack structure", () => {
  test("the same element types in the same order with and without a render context", () => {
    const readable = chain(stack(ctx, createElement("i")));
    const unreadable = chain(stack(undefined, createElement("i")));
    expect(unreadable).toEqual(readable);
    // RenderContext → Internals → DataProvider → ReadinessProvider → the body
    expect(readable.length).toBeGreaterThanOrEqual(5);
    expect(readable[0]).toBe(RenderContext.Provider);
    expect(readable[1]).toBe(InternalsContext.Provider);
  });
});

describe("the context the stack provides", () => {
  function Probe() {
    const rc = useContext(RenderContext);
    const ic = useContext(InternalsContext);
    return createElement("p", null, `${rc ? "ctx" : "none"}/${ic ? "internals" : "none"}`);
  }
  const render = (c: RenderContextValue | undefined) =>
    renderToStaticMarkup(
      <ProviderStack ctx={c} internals={internals} dataOptions={dataOptions} readiness={readiness}>
        <Probe />
      </ProviderStack>,
    );

  test("a readable document provides both", () => {
    expect(render(ctx)).toContain("ctx/internals");
  });
  test("an unreadable document provides neither (a null-context marker)", () => {
    expect(render(undefined)).toContain("none/none");
  });
  test("built-in parts still throw outside a renderer and inside an unreadable document", () => {
    function UsesContext() {
      useRenderContext();
      return null;
    }
    function UsesInternals() {
      useInternals();
      return null;
    }
    expect(() => renderToStaticMarkup(createElement(UsesContext))).toThrow();
    expect(() => renderToStaticMarkup(createElement(UsesInternals))).toThrow();
    expect(() =>
      renderToStaticMarkup(
        <ProviderStack
          ctx={undefined}
          internals={internals}
          dataOptions={dataOptions}
          readiness={readiness}
        >
          <UsesContext />
        </ProviderStack>,
      ),
    ).toThrow();
  });
});
