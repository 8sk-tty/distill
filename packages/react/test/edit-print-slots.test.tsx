// The print copy of a block whose edit form is open (renderer/edit-slot.tsx) is drawn in the form's place,
// outside the frame's children. It keeps the host's slots and tells them the print target and tier
// (m5.md 3.3: slots are used in all print paths, with the print target).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import { tick } from "./data-helpers.ts";
import { FakeElement, installFakeDom, type FakeDom } from "./fake-dom.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
const roots: Root[] = [];

beforeAll(async () => {
  dom = installFakeDom();
  createRoot = (await import("react-dom/client")).createRoot;
});
afterAll(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  dom.restore();
});

const doc = {
  version: "1",
  meta: { title: "Slots", locale: "en-US" },
  datasets: {},
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "note",
        type: "callout",
        title: "Titled callout",
        props: { tone: "info", body: "Body" },
      },
      { id: "ai", type: "insight", title: "Titled insight", props: { summary: "Summary" } },
    ],
  },
};

const Header = (p: { target: string; tier: string; children: ReactNode }) => (
  <div data-host="header" data-target={p.target} data-tier={p.tier}>
    {p.children}
  </div>
);

describe("an open edit form", () => {
  test.each(["note", "ai"])(
    "gives the host's `blockHeader` in the print copy the print target (%s)",
    async (id) => {
      const element = dom.document.createElement("div");
      dom.document.body.appendChild(element);
      const root = createRoot(element as unknown as Element);
      roots.push(root);
      await act(async () => {
        root.render(
          <DistillRenderer
            document={doc}
            editable
            onBlockEdit={async () => {}}
            slots={{ blockHeader: Header }}
          />,
        );
        await tick(32);
      });
      const block = () => element.find((el) => el.getAttribute("data-distill-block") === id)[0]!;
      const button = block().find((el) => el.hasAttribute("data-distill-edit-button"))[0]!;
      const props = Object.entries(button).find(([key]) => key.startsWith("__reactProps"))![1] as {
        onClick(): void;
      };
      await act(async () => {
        props.onClick();
        await tick(32);
      });
      const printed = block().find((el) => el.hasAttribute("data-distill-edit-print"))[0]!;
      const header = (el: FakeElement) => el.getAttribute("data-host") === "header";
      expect(printed.find(header)).toHaveLength(1);
      expect(printed.find(header)[0]!.getAttribute("data-target")).toBe("print");
      expect(printed.find(header)[0]!.getAttribute("data-tier")).toBe("print");
    },
  );
});
