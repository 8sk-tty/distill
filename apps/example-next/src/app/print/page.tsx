// Automated PDF route (design ch.7): mode="report" target="print". The PDF script waits for
// [data-distill-ready] and calls page.pdf(). Owner from stage 2: T2.3.
import doc from "../../../../../samples/clean/monthly-report.json";
import { DistillView } from "../distill-view";

// `report` is part of the document: a cover page, and "n / N" at the bottom of the other pages.
const report = { ...doc, report: { cover: true, pageNumbers: true } };

export default function PrintPage() {
  return <DistillView document={report} mode="report" target="print" />;
}
