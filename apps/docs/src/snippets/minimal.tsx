import { DistillRenderer } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";

export function Report({ document }: { document: unknown }) {
  return <DistillRenderer document={document} mode="report" />;
}
