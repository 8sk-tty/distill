"use client";
// Client wrapper (design ch.13): resolvers are functions, so they cannot be passed from a
// Server Component. Owner from stage 2: T2.3.
import { useRef } from "react";
import {
  DistillRenderer,
  useDistillPrint,
  type DistillHandle,
  type Mode,
  type Target,
} from "@8sk-tty/distill";
import { demoOrders } from "./initial/orders";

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
        resolvers={{ orders: demoOrders }}
      />
    </>
  );
}
