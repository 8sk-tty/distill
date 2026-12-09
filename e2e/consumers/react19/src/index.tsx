// Type-checks the emitted declarations (dist/index.d.ts) against this React version (T2.8).
import {
  DistillRenderer,
  defineBlock,
  useDistillPrint,
  type BlockComponentProps,
  type DistillHandle,
} from "@8sk-tty/distill";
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
