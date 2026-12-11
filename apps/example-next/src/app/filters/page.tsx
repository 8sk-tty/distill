// Filters in the URL: a shared link or a reload shows the dashboard with the same filters. The page
// is rendered per request, so the first render (the server's) already has the parameters.
import doc from "../../../../../samples/clean/filters-dashboard.json";
import { FiltersView } from "./filters-view";

export const dynamic = "force-dynamic";

export default function FiltersPage() {
  return (
    <main style={{ padding: 16 }}>
      <FiltersView document={doc} filters={doc.filters} />
    </main>
  );
}
