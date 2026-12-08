import doc from "../../../../samples/clean/monthly-report.json";
import { DistillView } from "./distill-view";

export default function Page() {
  return (
    <main style={{ padding: 16 }}>
      <h1>Distill example</h1>
      <DistillView document={doc} printButton />
    </main>
  );
}
