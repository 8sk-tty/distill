// Pages of the print pipeline e2e (T2.1). Selected by `?fixture=` through ./fixtures.ts.
import {
  DistillRenderer,
  useDistillPrint,
  type DistillHandle,
  type Resolver,
  type Row,
} from "@8sk-tty/distill";
import { useLayoutEffect, useMemo, useRef } from "react";
import doc from "./button-print.json";

declare global {
  interface Window {
    /** Resolver calls of the "remote" dataset, in order. */
    __printProbe?: { resolverCalls: { purpose: string; page: number; pageSize: number }[] };
  }
}

const REMOTE_TOTAL = 30;

/** 30 generated rows; every call is recorded on window.__printProbe (purpose included). */
function remoteResolver(): Resolver {
  return async ({ page, pageSize, purpose }) => {
    (window.__printProbe ??= { resolverCalls: [] }).resolverCalls.push({ purpose, page, pageSize });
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
