// Type-checks the emitted declarations (dist/index.d.ts) against this React version (T2.8).
import {
  DistillRenderer,
  defineBlock,
  useDistillPrint,
  type BlockComponentProps,
  type DistillHandle,
  type DistillState,
} from "@8sk-tty/distill";
import { getInitialQueries, type InitialQueryState } from "@8sk-tty/distill-schema";
import { useRef } from "react";
import { z } from "zod";

const P = z.strictObject({ text: z.string() });
const Echo = ({ block, reportSettled }: BlockComponentProps<z.output<typeof P>>) => {
  reportSettled("success");
  return <p>{block.props.text}</p>;
};
const echo = defineBlock({ name: "echo", props: P, component: Echo });

export function App({ doc }: { doc: unknown }) {
  const ref = useRef<DistillHandle>(null);
  const { print, status } = useDistillPrint(ref);
  return (
    <>
      <button type="button" disabled={status !== "idle"} onClick={() => void print()}>
        print
      </button>
      <DistillRenderer ref={ref} document={doc} blocks={[echo]} />
    </>
  );
}

// What a host saved from the renderer goes to the server as it is (m5.md 3.5).
export function prefetch(doc: unknown, saved: DistillState) {
  const state: InitialQueryState = saved;
  return getInitialQueries(doc, { mode: "dashboard", state });
}
