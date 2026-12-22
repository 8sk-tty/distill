// Custom blocks for the e2e scenarios (T2.5). Module-level constants: `blocks` keeps one identity (R1).
import { defineBlock, type BlockComponentProps } from "@8sk-tty/distill";
import { useEffect, useState } from "react";
import { z } from "zod";

const noProps = z.object({});

function Throws(_props: BlockComponentProps<z.output<typeof noProps>>): never {
  throw new Error("e2e: this custom block throws while rendering");
}

function NeverSettles({ block }: BlockComponentProps<z.output<typeof noProps>>) {
  // An async block must call `reportSettled`; this one never does.
  // A host is asked again for every mount: `window.__distillNeverMounts` counts them.
  useEffect(() => {
    const seen = window as { __distillNeverMounts?: number };
    seen.__distillNeverMounts = (seen.__distillNeverMounts ?? 0) + 1;
  }, []);
  return <p data-testid={`never-settles-${block.id}`}>まだ読み込み中のブロック</p>;
}

/** Small at first, 400px tall once its "request" is in; `window.__distillLateMounts` counts requests. */
function LateSettles({ reportSettled }: BlockComponentProps<z.output<typeof noProps>>) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const counter = window as { __distillLateMounts?: number };
    counter.__distillLateMounts = (counter.__distillLateMounts ?? 0) + 1;
    const timer = setTimeout(() => setDone(true), 600);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (done) reportSettled("success");
  }, [done, reportSettled]);
  return done ? <div style={{ height: 400 }}>読み込み完了</div> : <p>読み込み中のブロック</p>;
}

/** Takes `window.__distillLateMs` (default 4s) to load, then is 400px tall. */
function SlowSettles({ reportSettled }: BlockComponentProps<z.output<typeof noProps>>) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const ms = (window as { __distillLateMs?: number }).__distillLateMs ?? 4000;
    const timer = setTimeout(() => setDone(true), ms);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (done) reportSettled("success");
  }, [done, reportSettled]);
  const height = (window as { __distillLateHeight?: number }).__distillLateHeight ?? 400;
  return done ? <div style={{ height }}>読み込み完了</div> : <p>読み込み中のブロック</p>;
}

/** 400px tall until it has loaded (`window.__distillLateMs`), then 20px. */
function ShrinkSettles({ reportSettled }: BlockComponentProps<z.output<typeof noProps>>) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const ms = (window as { __distillLateMs?: number }).__distillLateMs ?? 4000;
    const timer = setTimeout(() => setDone(true), ms);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (done) reportSettled("success");
  }, [done, reportSettled]);
  return <div style={{ height: done ? 20 : 400 }}>{done ? "読み込み完了" : "読み込み中"}</div>;
}

export const e2eBlocks = [
  defineBlock({
    name: "e2e-shrink-settles",
    props: noProps,
    component: ShrinkSettles,
    async: true,
  }),
  defineBlock({ name: "e2e-slow-settles", props: noProps, component: SlowSettles, async: true }),
  defineBlock({ name: "e2e-throws", props: noProps, component: Throws }),
  defineBlock({ name: "e2e-never-settles", props: noProps, component: NeverSettles, async: true }),
  defineBlock({ name: "e2e-late-settles", props: noProps, component: LateSettles, async: true }),
];
