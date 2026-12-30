// Pages of the print pipeline e2e (T2.1). Selected by `?fixture=` through ./fixtures.ts.
import {
  DistillRenderer,
  useDistillPrint,
  type DistillHandle,
  type Resolver,
  type Row,
} from "@8sk-tty/distill";
import { useLayoutEffect, useMemo, useRef } from "react";
import { replacedDocument } from "../replaced-document.ts";
import { samples } from "../samples.ts";
import buttonPrint from "./button-print.json";

const doc: unknown = replacedDocument("button-print", buttonPrint);

declare global {
  interface Window {
    /** Resolver calls of the "remote" dataset, in order. */
    __printProbe?: {
      resolverCalls: { purpose: string; page: number; pageSize: number; filters: unknown }[];
    };
  }
}

const REMOTE_TOTAL = 30;

/** 30 generated rows; every call is recorded on window.__printProbe (purpose and filters included). */
function remoteResolver(): Resolver {
  return async ({ page, pageSize, purpose, filters }) => {
    (window.__printProbe ??= { resolverCalls: [] }).resolverCalls.push({
      purpose,
      page,
      pageSize,
      filters,
    });
    const rows: Row[] = [];
    for (let i = page * pageSize; i < Math.min((page + 1) * pageSize, REMOTE_TOTAL); i++)
      rows.push({ id: `remote-${i + 1}`, value: (i + 1) * 10 });
    return { rows, total: REMOTE_TOTAL };
  };
}

/** Host chrome that must not appear in the print: it carries `data-host-ui`. */
function HostBar({ children }: { children?: React.ReactNode }) {
  return (
    <header
      data-host-ui
      style={{
        padding: 8,
        borderBottom: "1px solid #ccc",
        display: "flex",
        gap: 12,
        alignItems: "center",
      }}
    >
      <strong>Host header</strong>
      {children}
    </header>
  );
}

/** A host print button driving `useDistillPrint` over a screen-mode Distill (switch + sortable table). */
export function ButtonPrintPage() {
  const ref = useRef<DistillHandle>(null);
  const { print, status } = useDistillPrint(ref);
  const resolvers = useMemo(() => ({ remote: remoteResolver() }), []);
  return (
    <div>
      <HostBar>
        <button id="print-button" type="button" onClick={() => void print()}>
          Print
        </button>
        <span data-testid="print-status">{status}</span>
      </HostBar>
      <DistillRenderer ref={ref} document={doc} resolvers={resolvers} />
    </div>
  );
}

/** Calls `print()` from a layout effect on mount: before the pipeline passive attach, and across the StrictMode simulated unmount. */
export function MountPrintPage() {
  const ref = useRef<DistillHandle>(null);
  const { print, status } = useDistillPrint(ref);
  const resolvers = useMemo(() => ({ remote: remoteResolver() }), []);
  useLayoutEffect(() => {
    void print();
  }, [print]);
  return (
    <div>
      <HostBar>
        <span data-testid="print-status">{status}</span>
      </HostBar>
      <DistillRenderer ref={ref} document={doc} resolvers={resolvers} />
    </div>
  );
}

/** `target="print"` mounted directly (no button): the marker stays set while it is mounted. */
export function DirectPrintPage() {
  const resolvers = useMemo(() => ({ remote: remoteResolver() }), []);
  return (
    <div>
      <HostBar />
      <DistillRenderer document={doc} mode="report" target="print" resolvers={resolvers} />
    </div>
  );
}

/**
 * A Playground sample (`?sample=clean/<name>`) in report mode with a button print and no host text or padding, so the
 * print copy can be compared with `target="print"` and Ctrl+P. The button has no visible text. A `sample` that is not
 * in the Playground samples renders "unknown sample: <name>" (as main.tsx does for an unknown fixture).
 */
export function SampleButtonPage() {
  const ref = useRef<DistillHandle>(null);
  const { print } = useDistillPrint(ref);
  const name = new URLSearchParams(location.search).get("sample") ?? "";
  const sample = Object.hasOwn(samples, name) ? samples[name] : undefined;
  if (!sample) return <p>unknown sample: {name}</p>;
  return (
    <div>
      <button id="print-button" type="button" aria-label="Print" onClick={() => void print()} />
      <DistillRenderer ref={ref} document={sample} mode="report" />
    </div>
  );
}
