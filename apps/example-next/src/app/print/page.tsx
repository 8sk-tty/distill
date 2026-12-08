// Automated PDF route (design ch.7): mode="report" target="print". The PDF script waits for
// [data-distill-ready] and calls page.pdf(). Owner from stage 2: T2.3.
import doc from "../../../../../samples/clean/monthly-report.json";
import { DistillView } from "../distill-view";

export default function PrintPage() {
  return <DistillView document={doc} mode="report" target="print" />;
}
