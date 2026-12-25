// What a reader must find on paper, derived from the document JSON (never from the output) for tests/full-pdf.spec.ts.
// The rules are the README's and docs/design/v1 (m3.md, m4.md, m5.md): `visibility` is judged by the mode that prints,
// `when` by the filters' default values, a switch prints by `printAs` (slides: the selected candidate), closed sections
// print open, a table prints at most `print.maxRows` rows after `transform` and `defaultSort`. Values are written with
// the library's own formatter (its rules have unit tests); the ref rows are the ones apps/playground/src/mock-rows.ts
// generates for the print page.
import { createFormatters } from "../../packages/react/src/i18n/index.ts";
import { mockRows } from "../../apps/playground/src/mock-rows.ts";

type Json = any;
export type PrintMode = "dashboard" | "report" | "slides";

export interface ExpectedText {
  /** Where in the document it comes from. */
  from: string;
  text: string;
}

export interface ExpectedTable {
  from: string;
  /** The header label of the first column: it must be on every page that holds a row of this table. */
  head: string;
  /** The first cell of each printed row, as printed. */
  firstCells: string[];
}

export interface Expected {
  texts: ExpectedText[];
  /** Text of blocks that are not drawn, left only where no drawn block has the same text. */
  forbidden: ExpectedText[];
  /** Section and block titles: none may be the last row of a page. */
  headings: ExpectedText[];
  tables: ExpectedTable[];
  /** Ids of the chart blocks that are drawn (a repeated chart once per copy). */
  charts: string[];
  /** A table with rows that come from a resolver (Ctrl+P prints only the loaded ones). */
  hasRef: boolean;
}

/** Print rows of the generated ref datasets (the page's default, `rows=40`). */
const REF_TOTAL = 40;

/** Markdown to the pieces of text a reader sees, one per run that no markup splits. */
function markdownPieces(source: string): string[] {
  return source
    .split("\n")
    .filter((line) => !/^\s*(```|~~~|\|?\s*:?-{3,}[-| :]*$|[-*_]{3,}\s*$)/.test(line))
    .flatMap((line) =>
      line
        .replace(/!\[[^\]]*\]\([^)]*\)/g, "|")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "|$1|")
        .replace(/<[^>]*>/g, "|")
        .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/, "")
        .replace(/^\s*\[[ xX]\]\s+/, "")
        .replace(/(\*\*|__|~~|`|\*)/g, "|")
        .split("|"),
    )
    .map((piece) => piece.trim())
    .filter((piece) => piece.length > 0);
}

const compare = (a: unknown, b: unknown): number => {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  return (a as number | string) < (b as number | string) ? -1 : 1;
};

/** A section, grid or stack with nothing in it that renders is left out, heading included (m3.md D-4). */
function renders(block: Json, mode: PrintMode, values: Record<string, unknown>): boolean {
  if (block.visibility !== undefined && !block.visibility.includes(mode)) return false;
  if (!holds(block.when, values)) return false;
  if (block.type === "page_break") return false;
  if (!["section", "grid", "stack", "switch"].includes(block.type)) return true;
  return (block.children ?? []).some((c: Json) => renders(c, mode, values));
}

function filterDefaults(doc: Json): Record<string, unknown> {
  return Object.fromEntries(
    (doc.filters ?? [])
      .filter((f: Json) => f.defaultValue !== undefined)
      .map((f: Json) => [f.id, f.defaultValue]),
  );
}

function holds(when: Json[] | undefined, values: Record<string, unknown>): boolean {
  return (when ?? []).every(({ filter, op, value }: Json) => {
    const current = values[filter];
    if (op === "set") return current !== undefined;
    if (op === "unset") return current === undefined;
    if (current === undefined) return false;
    if (op === "eq") return current === value;
    return (value as unknown[]).includes(current);
  });
}

/** The inline rows of a dataset under the filters' default values and the block's `transform`. */
function inlineRows(doc: Json, key: string, block: Json, values: Record<string, unknown>): Json[] {
  const dataset = doc.datasets[key];
  const keys: string[] = dataset.columns.map((c: Json) => c.key);
  let rows: Json[] = dataset.rows.map((row: Json) =>
    Array.isArray(row) ? Object.fromEntries(keys.map((k, i) => [k, row[i]])) : row,
  );
  for (const filter of doc.filters ?? []) {
    const value = values[filter.id];
    if (value === undefined) continue;
    for (const binding of filter.bindings) {
      if (binding.dataset !== key) continue;
      rows = rows.filter((r) => {
        const cell = r[binding.field];
        if (filter.type === "date_range") {
          const { from, to } = value as { from?: string; to?: string };
          const day = String(cell).slice(0, 10);
          return (from === undefined || day >= from) && (to === undefined || day <= to);
        }
        if (filter.type === "search")
          throw new Error("expected-print: a search default is not written here");
        return Array.isArray(value) ? value.includes(cell) : String(cell) === String(value);
      });
    }
  }
  const t = block.transform;
  if (!t) return rows;
  const ops: Record<string, (a: any, b: any) => boolean> = {
    eq: (a, b) => a === b,
    ne: (a, b) => a !== b,
    gt: (a, b) => a > b,
    gte: (a, b) => a >= b,
    lt: (a, b) => a < b,
    lte: (a, b) => a <= b,
  };
  for (const c of t.filter ?? []) {
    const op = ops[c.op];
    if (!op) throw new Error(`expected-print: transform op "${c.op}" is not written here`);
    rows = rows.filter((r) => r[c.field] !== null && op(r[c.field], c.value));
  }
  rows = sorted(rows, t.sort);
  return t.limit === undefined ? rows : rows.slice(0, t.limit);
}

function sorted(rows: Json[], sort: Json[] | undefined): Json[] {
  return sort === undefined
    ? rows
    : [...rows].sort((a, b) => {
        for (const { field, dir } of sort) {
          const order = compare(a[field], b[field]) * (dir === "desc" ? -1 : 1);
          if (order !== 0) return order;
        }
        return 0;
      });
}

export function expectedPrint(doc: Json, mode: PrintMode): Expected {
  const locale: string = doc.meta?.locale ?? "en-US";
  const format = createFormatters({ locale: undefined as never, meta: doc.meta ?? {} });
  const ja = locale.startsWith("ja");
  const values = filterDefaults(doc);
  const out: Expected = {
    texts: [],
    forbidden: [],
    headings: [],
    tables: [],
    charts: [],
    hasRef: false,
  };

  const add = (from: string, text: unknown, shown: boolean) => {
    if (typeof text !== "string" || text.trim() === "") return;
    (shown ? out.texts : out.forbidden).push({ from, text });
  };
  const prose = (from: string, body: unknown, markdown: boolean, shown: boolean) => {
    if (typeof body !== "string") return;
    for (const piece of markdown ? markdownPieces(body) : body.split("\n")) add(from, piece, shown);
  };

  /** `shown` false: the block and all inside it are not drawn. */
  function walk(block: Json, shown: boolean, repeat?: { field: string; value: unknown }) {
    const drawn = shown && renders(block, mode, values);
    const from = `${block.type}#${block.id}`;
    const props = block.props ?? {};
    const title = (heading: boolean) => {
      add(`${from} title`, block.title, drawn);
      if (heading && drawn && typeof block.title === "string")
        out.headings.push({ from, text: block.title });
    };
    switch (block.type) {
      case "grid":
      case "stack":
        for (const child of block.children ?? []) walk(child, drawn, repeat);
        return;
      case "section":
        title(true);
        for (const child of block.children ?? []) walk(child, drawn, repeat);
        break;
      case "page_break":
        return;
      case "switch": {
        const children: Json[] = block.children ?? [];
        const offered = children.filter((c) => renders(c, mode, values));
        const selected = offered.find((c) => c.id === props.defaultValue) ?? offered[0];
        const printAs =
          mode === "slides"
            ? "current"
            : (props.printAs ??
              (props.control === "select" || offered.length >= 6 ? "current" : "all"));
        // The switch's own title is the accessible name of its control, not text on the page.
        for (const child of children)
          walk(
            child,
            drawn && (printAs === "all" || (printAs === "current" && child === selected)),
            repeat,
          );
        return;
      }
      case "repeat": {
        const dataset = doc.datasets[block.dataset];
        const all: unknown[] = props.values ?? [
          ...new Set(inlineRows(doc, block.dataset, block, values).map((r) => r[props.by])),
        ];
        const copies = all.slice(0, props.max ?? 24);
        title(true);
        for (const value of copies) {
          add(`${from} copy`, String(value), drawn);
          walk(
            { ...props.template, dataset: block.dataset, id: `${block.id}[${String(value)}]` },
            drawn,
            dataset.type === "inline" ? { field: props.by, value } : undefined,
          );
        }
        break;
      }
      case "markdown":
        title(true);
        prose(from, props.content, true, drawn);
        break;
      case "callout":
        title(false);
        prose(from, props.body, props.format === "markdown", drawn);
        break;
      case "insight":
        title(true);
        prose(`${from} summary`, props.summary, props.format === "markdown", drawn);
        // A slide shows the summary alone: highlights and concerns are notes, which never print (m4.md 3.1).
        for (const list of ["highlights", "concerns"])
          for (const item of props[list] ?? [])
            prose(
              `${from} ${list}`,
              item.text,
              props.format === "markdown",
              drawn && mode !== "slides",
            );
        for (const ref of props.refs ?? []) add(`${from} ref`, ref.label, drawn);
        break;
      case "divider":
        add(from, props.label, drawn);
        break;
      case "image":
        add(from, props.caption, drawn);
        break;
      case "kpi_grid":
        title(true);
        for (const item of props.items) {
          add(`${from} label`, item.label, drawn);
          add(`${from} value of ${item.label}`, format.number(item.value, item.format), drawn);
          // A tile shows three comparisons at most (README, kpi_grid).
          (item.comparisons ?? []).forEach((c: Json, i: number) =>
            add(`${from} comparison label`, c.label, drawn && i < 3),
          );
          add(`${from} target label`, item.target?.label, drawn);
        }
        break;
      case "chart":
        title(true);
        if (drawn) out.charts.push(block.id);
        break;
      case "table": {
        title(true);
        const dataset = doc.datasets[block.dataset];
        const columns: Json[] = (props.columns ?? dataset.columns.map((c: Json) => c.key)).map(
          (key: string) =>
            dataset.columns.find((c: Json) => c.key === key) ?? {
              ...props.sparklines.find((s: Json) => s.key === key),
              type: "sparkline",
            },
        );
        const ref = dataset.type === "ref";
        let rows: Json[];
        if (ref) rows = mockRows(dataset.columns, REF_TOTAL);
        else if (dataset.type === "url") rows = [];
        else rows = sorted(inlineRows(doc, block.dataset, block, values), props.defaultSort);
        if (repeat) rows = rows.filter((r) => r[repeat.field] === repeat.value);
        if (ref && drawn) out.hasRef = true;
        const max = block.print?.maxRows ?? 500;
        const printed = rows.slice(0, max);
        if (drawn && rows.length > max)
          add(
            `${from} omitted rows`,
            ja ? `他 ${rows.length - max} 件` : `${rows.length - max} more rows`,
            true,
          );
        if (rows.length > 0)
          for (const column of columns) add(`${from} header`, column.label ?? column.key, drawn);
        printed.forEach((row, i) => {
          for (const column of columns.filter((c) => c.type !== "sparkline"))
            add(
              `${from} row ${i + 1} of ${printed.length}, ${column.key}`,
              format.cell(row[column.key], column),
              drawn,
            );
          if (props.rowDetail?.print === "expanded")
            for (const key of props.rowDetail.columns) {
              const column = dataset.columns.find((c: Json) => c.key === key);
              add(`${from} row ${i + 1} detail ${key}`, format.cell(row[key], column), drawn);
            }
        });
        if (drawn && printed.length > 0 && props.groupBy === undefined) {
          const first = columns[0];
          out.tables.push({
            from,
            head: first.label ?? first.key,
            firstCells: printed.map((row) => format.cell(row[first.key], first)),
          });
        }
        break;
      }
      default:
        throw new Error(`expected-print: block type "${block.type}" is not written here`);
    }
    add(`${from} description`, block.description, drawn);
    add(`${from} source`, block.source, drawn);
    prose(`${from} footnote`, block.footnote, false, drawn);
  }

  // The filters that narrow the print are listed at its top.
  for (const filter of doc.filters ?? [])
    if (values[filter.id] !== undefined) add(`filter#${filter.id} condition`, filter.label, true);
  walk(doc.root, true);
  const shown = squashText(out.texts.map((t) => t.text).join(""));
  out.forbidden = out.forbidden.filter((t) => {
    const s = squashText(t.text);
    return s.length >= 6 && !shown.includes(s);
  });
  return out;
}

export const squashText = (s: string): string => s.normalize("NFKC").replace(/[\s­‎‏⁦-⁩]+/g, "");
