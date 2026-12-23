// m5.md 3.6 and the Ctrl+P snapshot: a CSV export asked for while a url table loads is not lost when
// the user prints before the rows arrive. The file is made from the screen rows (print rows may be cut
// at `print.maxRows`), so rows that arrive during the print are saved on the way back. The Renderer is mounted on the small DOM of fake-dom.ts and
// gets the same `beforeprint` / `afterprint` events as in a browser.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { getMessages } from "../src/i18n/index.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type { DistillRendererProps, UrlResult } from "../src/types.ts";
import { tick } from "./data-helpers.ts";
import { FakeElement, installFakeDom, type FakeDom } from "./fake-dom.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
const roots: Root[] = [];
/** The names of the files saved. */
const saved: string[] = [];
let createObjectURL: { mockRestore(): void };

beforeAll(async () => {
  dom = installFakeDom();
  Object.defineProperties(FakeElement.prototype, {
    // what a download needs beyond the fake DOM
    append: {
      configurable: true,
      value(this: FakeElement, child: FakeElement) {
        this.appendChild(child);
      },
    },
    remove: {
      configurable: true,
      value(this: FakeElement) {
        this.parentNode?.removeChild(this);
      },
    },
    click: {
      configurable: true,
      value(this: FakeElement & { download?: string }) {
        saved.push(this.download ?? "");
      },
    },
  });
  createObjectURL = spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
  createRoot = (await import("react-dom/client")).createRoot;
});
afterAll(() => {
  for (const key of ["append", "remove", "click"])
    Reflect.deleteProperty(FakeElement.prototype, key);
  createObjectURL.mockRestore();
  dom.restore();
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  saved.length = 0;
});

const en = getMessages("en");
const doc = {
  version: "1",
  meta: { title: "Url", locale: "en-US" },
  datasets: {
    api: {
      type: "url",
      url: "https://example.com/api/sales.json",
      columns: [{ key: "region", label: "Region", type: "string" }],
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [{ id: "t", type: "table", title: "Sales", dataset: "api" }],
  },
};

const sleep = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await tick(32);
  });

async function mount(mode: DistillRendererProps["mode"]) {
  let resolve!: (value: UrlResult) => void;
  let reject!: (error: Error) => void;
  const call = new Promise<UrlResult>((a, b) => {
    resolve = a;
    reject = b;
  });
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  await act(async () => {
    root.render(
      <DistillRenderer
        document={doc}
        mode={mode}
        csvExport
        allowedUrls={["https://example.com/api/"]}
        urlHandler={() => call}
      />,
    );
    await tick(32);
  });
  await sleep(150);
  const buttons = () =>
    element.find((el) => el.tagName === "BUTTON" && el.textContent === en.csvExport);
  const act_ = async (run: () => void) => {
    await act(async () => {
      run();
      await tick(32);
    });
    await sleep(150);
  };
  return {
    buttons,
    text: () => element.textContent,
    printing: () => element.find((el) => el.getAttribute("data-distill-target") === "print"),
    press: () =>
      act_(() => {
        const button = buttons()[0]!;
        const key = Object.keys(button).find((k) => k.startsWith("__reactProps"))!;
        (button as unknown as Record<string, { onClick(): void }>)[key]!.onClick();
      }),
    print: (type: "beforeprint" | "afterprint") =>
      act_(() => void globalThis.dispatchEvent(new Event(type))),
    arrive: () => act_(() => resolve({ rows: [{ region: "East" }] })),
    fail: () => act_(() => reject(new Error("boom"))),
  };
}

for (const mode of ["dashboard", "report"] as const) {
  describe(`${mode}: an export asked for while the url table loads, then Ctrl+P`, () => {
    test("rows arrive while printing: the file is made once, after it, with no button on paper", async () => {
      const view = await mount(mode);
      await view.press();
      await view.print("beforeprint");
      expect(view.printing().length).toBeGreaterThan(0);
      expect(view.buttons()).toHaveLength(0);
      expect(view.text()).not.toContain(en.csvExporting);
      await view.arrive();
      expect(view.buttons()).toHaveLength(0);
      expect(view.text()).not.toContain(en.csvExported);
      expect(saved).toEqual([]);
      await view.print("afterprint");
      expect(saved).toEqual(["Sales.csv"]);
      expect(view.text()).toContain(en.csvExported);
    });

    test("rows arrive after printing: the file is made once", async () => {
      const view = await mount(mode);
      await view.press();
      await view.print("beforeprint");
      await view.print("afterprint");
      expect(view.text()).toContain(en.csvExporting);
      await view.arrive();
      expect(saved).toEqual(["Sales.csv"]);
      expect(view.text()).toContain(en.csvExported);
    });

    test("the load fails while printing: no file, and the button says so afterwards", async () => {
      const view = await mount(mode);
      await view.press();
      await view.print("beforeprint");
      await view.fail();
      await view.print("afterprint");
      expect(saved).toEqual([]);
      expect(view.text()).toContain(en.csvFailed);
    });
  });
}

test("slides: a loading url table has no export button, so there is nothing to lose", async () => {
  const view = await mount("slides");
  expect(view.buttons()).toHaveLength(0);
  await view.arrive();
  expect(view.buttons().length).toBeGreaterThan(0);
  expect(saved).toEqual([]);
});
