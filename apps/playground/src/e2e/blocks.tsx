// Custom blocks for the e2e scenarios (T2.5). Module-level constants: `blocks` keeps one identity (R1).
import { defineBlock, type BlockComponentProps } from "@8sk-tty/distill";
import { z } from "zod";

const noProps = z.object({});

function Throws(_props: BlockComponentProps<z.output<typeof noProps>>): never {
  throw new Error("e2e: this custom block throws while rendering");
}

function NeverSettles({ block }: BlockComponentProps<z.output<typeof noProps>>) {
  // An async block must call `reportSettled`; this one never does.
  return <p data-testid={`never-settles-${block.id}`}>まだ読み込み中のブロック</p>;
}

export const e2eBlocks = [
  defineBlock({ name: "e2e-throws", props: noProps, component: Throws }),
  defineBlock({ name: "e2e-never-settles", props: noProps, component: NeverSettles, async: true }),
];
