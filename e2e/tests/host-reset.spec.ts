import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, type Page, test } from "@playwright/test";
import { manifestSampleUrl } from "../fixtures/samples.ts";

/*
 * A host's own reset in a layer below Distill's (Tailwind v4's preflight, imported before Distill or with the
 * `@layer` statement of ADR 0003) changes nothing the reader sees inside Distill. `css-hosts.spec.ts` checks the
 * same against a real host on two pages; here the reset is added to a page that has the parts those two do not:
 * the headings of a printed-out switch, the filter fields, the edit form.
 */

const ROOT = "[data-distill-root]";
const PREFLIGHT = readFileSync(
  createRequire(new URL("../hosts/tw4/package.json", import.meta.url)).resolve(
    "tailwindcss/preflight.css",
  ),
  "utf8",
).replace(/--theme\(\s*--[\w-]+,([\s\S]*?)\)/g, "$1");

/** What a reset moves or recolours. Not here: values with no effect (`tab-size`, the `color` of an `hr`). */
const PROPERTIES = [
  "display",
  "vertical-align",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "list-style-type",
  "background-color",
  "border-radius",
  "opacity",
  ...["top", "right", "bottom", "left"].flatMap((side) => [
    `margin-${side}`,
    `padding-${side}`,
    `border-${side}-width`,
  ]),
];

const read = (page: Page) =>
  page.evaluate(
    ({ root, properties }) => {
      const found: string[] = [];
      for (const el of document.querySelectorAll(`${root}, ${root} *`)) {
        const style = getComputedStyle(el);
        // The chart's slider for assistive technology is there to be focused, not seen.
        if (style.opacity === "0") continue;
        const box = el.getBoundingClientRect();
        const values = properties.map((name) => `${name}:${style.getPropertyValue(name)}`);
        if (el.tagName !== "HR") values.push(`color:${style.color}`);
        if (el.tagName === "INPUT")
          values.push(`placeholder:${getComputedStyle(el, "::placeholder").color}`);
        values.push(`box:${[box.x, box.y, box.width, box.height].map(Math.round).join()}`);
        const marks = [...el.attributes].map((a) => a.name).filter((n) => n.startsWith("data-"));
        found.push(`${el.tagName.toLowerCase()}[${marks.join()}] ${values.join("; ")}`);
      }
      return found;
    },
    { root: ROOT, properties: PROPERTIES },
  );

const PAGES = [
  { sample: "edge/slides-overflow", mode: "report", has: "[data-ds-candidate-heading]" },
  { sample: "clean/kpi-dashboard", mode: "report", has: "[data-distill-chart-plot] svg" },
  { sample: "clean/kpi-dashboard", mode: "dashboard", has: "button" },
  { sample: "clean/filters-dashboard", mode: "dashboard", has: "input[type=search]" },
] as const;

test.describe("a host's reset below Distill's layer", () => {
  for (const { sample, mode, has } of PAGES) {
    test(`changes nothing in ${sample}, ${mode}`, async ({ page }) => {
      await page.goto(`${manifestSampleUrl(sample, { mode, width: 1280 })}&editable=1`);
      await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
      await expect(page.locator(`${ROOT} ${has}`).first()).toBeAttached();
      const edit = page.locator("[data-distill-edit-button]").first();
      if (mode === "dashboard" && (await edit.count()) > 0) {
        await edit.click();
        await expect(page.locator("[data-distill-edit-form]").first()).toBeVisible();
      }
      await page.addStyleTag({
        content: "*,*::before,*::after{transition:none!important;animation:none!important}",
      });
      await page.evaluate(() => document.fonts.ready);
      const before = await read(page);
      expect(await read(page), "the page has settled").toEqual(before);

      await page.evaluate((css) => {
        const outside = document.createElement("button");
        outside.id = "outside";
        document.body.append(outside);
        const style = document.createElement("style");
        style.textContent = `@layer base{${css}}`;
        document.head.prepend(style);
      }, PREFLIGHT);
      // The reset is in force on the host's own elements.
      await expect(page.locator("#outside")).toHaveCSS("padding-top", "0px");
      expect(await read(page)).toEqual(before);
    });
  }
});
