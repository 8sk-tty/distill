// One M3 sample (`?sample=clean/<name>`, also one the manifest marks `pending`) on each of the three print paths, for
// e2e/tests/print-structure.spec.ts. The page has no host text or padding, so the three paths print the same report.
//   path=button   screen tree + a `useDistillPrint` button (#print-button): the offscreen print copy
//   path=direct   `target="print"` mounted directly
//   path=ctrlp    the screen tree alone; page.pdf() fires `beforeprint`, which is what Ctrl+P does. Ctrl+P prints the
//                 host's own page (no named @page, ADR 0003), so this host declares the A4 / 12mm page `distill-a4`
//                 has, as an unnamed @page (the same as e2e/tests/pages.spec.ts)
// The same URL parameters as the e2e page (../e2e/url-props.ts): hiddenSeries=, openSections=, dir=, colorScheme=,
// editable=1 (an `onBlockEdit` host that applies the edit). Ref tables are served by a small generated resolver
// (`rows=<n>`, default 40). window.__printSample.ready turns true when the renderer reports it is ready.
import {
  DistillRenderer,
  useDistillPrint,
  type DistillHandle,
  type Resolver,
} from "@8sk-tty/distill";
import type { Column } from "@8sk-tty/distill-schema";
import { useMemo, useRef, useState, type ReactElement } from "react";
import { allSamples, mockResolver } from "../samples.ts";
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

type RefDataset = { type?: string; sourceKey?: string; columns?: Column[] };

/** One generated resolver per ref sourceKey, over the union of the columns of its datasets. */
function resolversOf(doc: unknown, total: number): Record<string, Resolver> {
  const datasets = (doc as { datasets?: Record<string, RefDataset> } | null)?.datasets ?? {};
  const byKey = new Map<string, Map<string, Column>>();
  for (const ds of Object.values(datasets)) {
    if (ds.type !== "ref" || ds.sourceKey === undefined) continue;
    const columns = byKey.get(ds.sourceKey) ?? new Map<string, Column>();
    for (const c of ds.columns ?? []) if (!columns.has(c.key)) columns.set(c.key, c);
    byKey.set(ds.sourceKey, columns);
  }
  const out = Object.create(null) as Record<string, Resolver>;
  for (const [key, columns] of byKey) out[key] = mockResolver([...columns.values()], total);
  return out;
}

function M3SamplePage(): ReactElement {
  const params = new URLSearchParams(location.search);
  const name = params.get("sample") ?? "";
  const path = params.get("path") ?? "button";
  const base = Object.hasOwn(allSamples, name) ? allSamples[name] : undefined;
  const urlProps = useMemo(() => readUrlProps(location.search), []);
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
    [urlProps],
  );
  const total = Number(params.get("rows") ?? 40);
  const resolvers = useMemo(() => resolversOf(base, total), [base, total]);
  const ref = useRef<DistillHandle>(null);
  const { print } = useDistillPrint(ref);
  if (base === undefined) return <p>unknown sample: {name}</p>;
  return (
    <div>
      {path === "ctrlp" ? <style>{"@page { size: 210mm 297mm; margin: 12mm; }"}</style> : null}
      {path === "button" ? (
        <button id="print-button" type="button" aria-label="Print" onClick={() => void print()} />
      ) : null}
      <DistillRenderer
        ref={ref}
        document={doc}
        mode="report"
        {...(path === "direct" ? { target: "print" as const } : {})}
        resolvers={resolvers}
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
