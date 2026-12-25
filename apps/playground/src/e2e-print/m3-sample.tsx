// One sample (`?sample=clean/<name>` or `edge/<name>`, also one the manifest marks `pending`) on each of the three print
// paths, for e2e/tests/print-structure.spec.ts, full-pdf.spec.ts and the manual print check. The page has no host text
// or padding in print, so the three paths print the same document.
//   path=button   screen tree + a `useDistillPrint` button (#print-button): the offscreen print copy
//   path=direct   `target="print"` mounted directly
//   path=ctrlp    the screen tree alone; page.pdf() fires `beforeprint`, which is what Ctrl+P does. Ctrl+P prints the
//                 host's own page (no named @page, ADR 0003), so this host declares the A4 / 12mm page `distill-a4`
//                 has, as an unnamed @page (the same as e2e/tests/pages.spec.ts)
// `mode=dashboard|report|slides` is the mode of the mounted Renderer (default report). The print button prints in
// report mode unless the mode is slides.
// The same URL parameters as the e2e page (../e2e/url-props.ts): hiddenSeries=, openSections=, dir=, colorScheme=,
// editable=1 (an `onBlockEdit` host that applies the edit), and `variant=` (closed-ref, closed-chart, closed-evidence:
// a named sample with a case it does not hold; see `withVariant`). Ref tables are served by a small generated resolver
// (`rows=<n>`, default 40), `paging: "cursor"` ones by the cursor fixture and `url` datasets by mock-url.ts. window.__printSample.ready turns true when the renderer reports it is ready.
import {
  DistillRenderer,
  useDistillPrint,
  type DistillHandle,
  type Mode,
  type Resolver,
} from "@8sk-tty/distill";
import type { Column } from "@8sk-tty/distill-schema";
import { useMemo, useRef, useState, type ReactElement } from "react";
import { mockUrlProps } from "../mock-url.ts";
import { allSamples, mockResolver, mockRows } from "../samples.ts";
import { buildCursorResolvers } from "../e2e/cursor-fixture.ts";
import { makeEditHost } from "../e2e/edit-host.ts";
import { readUrlProps } from "../e2e/url-props.ts";

declare global {
  interface Window {
    __printSample?: { ready: boolean; errors: number; edits: unknown[] };
  }
}

/** The page's probe for the spec: one object per page load, made when the module loads (not while rendering). */
const probe: NonNullable<Window["__printSample"]> = { ready: false, errors: 0, edits: [] };
window.__printSample = probe;

type RefDataset = { type?: string; sourceKey?: string; columns?: Column[]; paging?: string };

/** The union of the columns of the ref datasets per sourceKey, of the cursor ones or of the others. */
function refColumns(doc: unknown, cursor: boolean): Map<string, Column[]> {
  const datasets = (doc as { datasets?: Record<string, RefDataset> } | null)?.datasets ?? {};
  const byKey = new Map<string, Map<string, Column>>();
  for (const ds of Object.values(datasets)) {
    if (ds.type !== "ref" || ds.sourceKey === undefined) continue;
    if ((ds.paging === "cursor") !== cursor) continue;
    const columns = byKey.get(ds.sourceKey) ?? new Map<string, Column>();
    for (const c of ds.columns ?? []) if (!columns.has(c.key)) columns.set(c.key, c);
    byKey.set(ds.sourceKey, columns);
  }
  return new Map([...byKey].map(([key, columns]) => [key, [...columns.values()]]));
}

/** One generated page resolver per ref sourceKey. */
function resolversOf(doc: unknown, total: number): Record<string, Resolver> {
  const out = Object.create(null) as Record<string, Resolver>;
  for (const [key, columns] of refColumns(doc, false)) out[key] = mockResolver(columns, total);
  return out;
}

type Node = { id?: string; dataset?: string; props?: Record<string, unknown>; children?: Node[] };
type Doc = { root: Node; datasets: Record<string, unknown> };

const findNode = (node: Node, id: string): Node | undefined =>
  node.id === id ? node : node.children?.map((c) => findNode(c, id)).find((n) => n !== undefined);

/**
 * `variant=` changes a named sample into a case no sample holds (samples are not this page's to edit). Each one is a
 * small edit of a copy of the document:
 *   closed-ref       m3-collapse-report: the table in the closed section `faq-closed-a` reads a `ref` dataset (a
 *                    Ctrl+P snapshot never opened that section, so the table has no rows: `printNotLoaded`)
 *   closed-chart     m3-collapse-report: `faq-open` starts closed, so its chart sits in a closed section
 *   closed-evidence  m3-insight-edit: the section `evidence`, which the refs of the insights point at, is a
 *                    collapsible section that starts closed
 */
function withVariant(base: unknown, variant: string | null): unknown {
  if (variant === null || base === undefined) return base;
  const doc = structuredClone(base) as Doc;
  if (variant === "closed-ref") {
    doc.datasets["closedRef"] = {
      type: "ref",
      sourceKey: "closed-ref",
      columns: [
        { key: "month", label: "Month", type: "date", format: { dateStyle: "medium" } },
        { key: "sales", label: "Sales", type: "number" },
        { key: "cost", label: "Cost", type: "number" },
      ],
    };
    const table = findNode(doc.root, "closed-a-table");
    if (table) table.dataset = "closedRef";
  } else if (variant === "closed-chart") {
    const section = findNode(doc.root, "faq-open");
    if (section?.props) section.props["defaultOpen"] = false;
  } else if (variant === "closed-evidence") {
    const section = findNode(doc.root, "evidence");
    if (section) section.props = { collapsible: true, defaultOpen: false, numbered: true };
  }
  return doc;
}

/** The query string is fixed for the life of the page, so it is read once (a render-time read would change every render). */
const params = new URLSearchParams(location.search);
const name = params.get("sample") ?? "";
const path = params.get("path") ?? "button";
const urlProps = readUrlProps(location.search);
const base = withVariant(
  Object.hasOwn(allSamples, name) ? allSamples[name] : undefined,
  params.get("variant"),
);
const total = Number(params.get("rows") ?? 40);
const resolvers = resolversOf(base, total);
const cursorResolvers = buildCursorResolvers(
  refColumns(base, true),
  (columns) => mockRows(columns, total),
  { withTotal: true, delayMs: 0, log: Object.create(null) },
);
const mockUrl = mockUrlProps(base);
const requested = params.get("mode");
const mode: Mode = requested === "dashboard" || requested === "slides" ? requested : "report";

function M3SamplePage(): ReactElement {
  const [edited, setEdited] = useState<unknown>(undefined);
  const doc = edited ?? base;
  const docRef = useRef(doc);
  docRef.current = doc;
  const onBlockEdit = useMemo(
    () =>
      makeEditHost({
        shown: docRef,
        onApplied: setEdited,
        delayMs: urlProps.editDelayMs,
        fail: urlProps.editFail,
        log: probe.edits as never[],
      }),
    [],
  );
  const ref = useRef<DistillHandle>(null);
  const { print } = useDistillPrint(ref);
  if (base === undefined) return <p>unknown sample: {name}</p>;
  return (
    <div>
      {path === "ctrlp" ? <style>{"@page { size: 210mm 297mm; margin: 12mm; }"}</style> : null}
      {path === "button" ? (
        <>
          <style>{"@media print { #print-button { display: none } }"}</style>
          <button id="print-button" type="button" aria-label="Print" onClick={() => void print()}>
            Print
          </button>
        </>
      ) : null}
      <DistillRenderer
        ref={ref}
        document={doc}
        mode={mode}
        {...(path === "direct" ? { target: "print" as const } : {})}
        resolvers={resolvers}
        cursorResolvers={cursorResolvers}
        {...mockUrl}
        {...urlProps.props}
        {...(urlProps.props.editable ? { onBlockEdit } : {})}
        onReady={({ errors }) => Object.assign(probe, { ready: true, errors })}
      />
    </div>
  );
}

export const fixtures: Record<string, () => ReactElement> = {
  "m3-sample": () => <M3SamplePage />,
};
