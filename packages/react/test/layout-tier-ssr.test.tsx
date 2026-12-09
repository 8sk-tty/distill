import { expect, test } from "bun:test";
import { useRef } from "react";
import { renderToString } from "react-dom/server";
import { DistillRenderer } from "../src/index.ts";
import { useTier } from "../src/layout/index.ts";
import type { Target } from "../src/types.ts";

function Probe({ target }: { target: Target }) {
  const ref = useRef<HTMLDivElement>(null);
  const tier = useTier(ref, target);
  return <div ref={ref} data-tier={tier} />;
}

test("SSR / first render of useTier is wide (no layout-dependent first render)", () => {
  expect(renderToString(<Probe target="screen" />)).toContain('data-tier="wide"');
});

test("useTier is fixed to print for target=print (no measuring)", () => {
  expect(renderToString(<Probe target="print" />)).toContain('data-tier="print"');
});

const doc = {
  version: "1",
  meta: { title: "t" },
  root: {
    id: "root",
    type: "grid",
    children: [{ id: "m", type: "markdown", props: { content: "x" } }],
  },
};

test("the renderer root says wide on the server render, and print carries no container-type", () => {
  const screen = renderToString(<DistillRenderer document={doc} />);
  expect(screen).toContain('data-distill-tier="wide"');
  const print = renderToString(<DistillRenderer document={doc} target="print" />);
  expect(print).toContain('data-distill-tier="print"');
  // T1.1 owns the root's container-type (screen only). This guard holds before and after it lands.
  expect(print).not.toContain("container-type");
});
