"use client";
// The rows the Server Component fetched are passed as `initialData`: the first screen calls no
// resolver. A later sort or page calls it, here in the browser.
import { DistillRenderer, type InitialData, type Mode, type Resolver } from "@8sk-tty/distill";
import { demoOrders } from "./orders";

declare global {
  interface Window {
    /** What the demo's e2e spec reads: the browser's resolver calls and the reported codes. */
    __distillDemo?: { calls: number; codes: string[] };
  }
}

const demo = () => (window.__distillDemo ??= { calls: 0, codes: [] });

const orders: Resolver = (query) => {
  demo().calls += 1;
  return demoOrders(query);
};
const resolvers = { orders };

export function InitialView({
  document,
  initialData,
  mode,
}: {
  document: unknown;
  initialData: InitialData;
  mode: Mode;
}) {
  return (
    <DistillRenderer
      document={document}
      mode={mode}
      resolvers={resolvers}
      initialData={initialData}
      onError={(event) => {
        if (event.kind === "diagnostics") {
          demo().codes.push(...event.diagnostics.map((d) => d.code));
        }
      }}
    />
  );
}
