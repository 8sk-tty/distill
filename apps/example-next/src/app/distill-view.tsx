"use client";
// Client wrapper (design ch.13): resolvers are functions, so they cannot be passed from a
// Server Component. Owner from stage 2: T2.3.
import { useRef } from "react";
import {
  DistillRenderer,
  useDistillPrint,
  type DistillHandle,
  type Mode,
  type Resolver,
  type Target,
} from "@8sk-tty/distill";

const orders: Resolver = async ({ page, pageSize }) => {
  const total = 1200;
  const start = page * pageSize;
  const rows = Array.from({ length: Math.max(0, Math.min(pageSize, total - start)) }, (_, k) => {
    const i = start + k;
    return {
      orderId: `ORD-${10000 + i}`,
      customer: `顧客 ${i + 1}`,
      plan: ["Starter", "Pro", "Enterprise"][i % 3] ?? "Pro",
      amount: ((i * 7919) % 90000) + 10000,
      orderedAt: "2026-11-30T09:00:00+09:00",
    };
  });
  return { rows, total };
};

export function DistillView({
  document,
  mode = "dashboard",
  target = "screen",
  printButton = false,
}: {
  document: unknown;
  mode?: Mode;
  target?: Target;
  /** Button print path: a host button that calls useDistillPrint(ref). */
  printButton?: boolean;
}) {
  const ref = useRef<DistillHandle>(null);
  const { print, status } = useDistillPrint(ref);
  return (
    <>
      {printButton && (
        <button
          type="button"
          data-testid="print-button"
          disabled={status !== "idle"}
          onClick={() => void print()}
        >
          {status === "idle" ? "印刷 / PDF" : "準備中…"}
        </button>
      )}
      <DistillRenderer
        ref={ref}
        document={document}
        mode={mode}
        target={target}
        resolvers={{ orders }}
      />
    </>
  );
}
