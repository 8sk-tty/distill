import { DistillRenderer, type DistillErrorEvent } from "@8sk-tty/distill";

/** Reports everything except the sizes over the recommended ones. */
function report(event: DistillErrorEvent) {
  if (event.kind !== "diagnostics") return console.error(event);
  const diagnostics = event.diagnostics.filter((d) => !d.code.endsWith("_over_recommended"));
  if (diagnostics.length > 0) console.error({ ...event, diagnostics });
}

export function Report({ document }: { document: unknown }) {
  return <DistillRenderer document={document} onError={report} />;
}
