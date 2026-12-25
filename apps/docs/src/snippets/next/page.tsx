import { DistillView } from "./distill-view";
import document from "./document.json";

export default function Page() {
  return <DistillView document={document} />;
}
