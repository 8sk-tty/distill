import { DistillRenderer } from "@8sk-tty/distill";

export function Report({ document }: { document: unknown }) {
  return <DistillRenderer document={document} limits={{ maxRowsPerDataset: 20_000 }} />;
}
