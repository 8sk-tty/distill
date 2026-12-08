// STUB (stage 0). Owner from stage 1: see the strategy (T1.6–T1.9). Keep the exported signature.
import type { BlockComponentProps } from "../../types.ts";
import { Card } from "../../ui/index.tsx";

export function Markdown({ block }: BlockComponentProps<unknown>) {
  return (
    <Card title={block.title} description={block.description}>
      <p>{block.type} (stub)</p>
    </Card>
  );
}
