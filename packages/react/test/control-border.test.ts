// S22 (docs/design/v1/m8.md 3.5): the edge that shows where a text field or a select is keeps 3:1. The pale
// --ds-border is for cards and table lines only; css.test.ts checks the ratio of the colour used here.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (path: string) => readFileSync(join(import.meta.dirname, "../src", path), "utf8");

test("S22: text fields, selects and the edit textarea take a border colour with 3:1", () => {
  const classes = [
    read("filters/classes.ts").match(/export const FIELD = `([^`]*)`/)?.[1],
    read("ui/select.tsx").match(/<select\n[\s\S]*?className="([^"]*)"/)?.[1],
    read("edit/edit-form.tsx").match(/"(ds:box-border ds:block ds:min-h-40[^"]*)"/)?.[1],
  ];
  for (const value of classes) {
    expect(value).toContain("ds:border-(color:--ds-muted-fg)");
    expect(value).not.toContain("ds:border-(color:--ds-border)");
  }
});
