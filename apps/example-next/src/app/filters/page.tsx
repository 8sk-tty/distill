// Filters in the URL: a shared link or a reload shows the dashboard with the same filters. The
// server reads the parameters, so the first render already has them.
import doc from "../../../../../samples/clean/filters-dashboard.json";
import { filtersFromParams } from "./filter-params";
import { FiltersView } from "./filters-view";

export default async function FiltersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <main style={{ padding: 16 }}>
      <FiltersView
        document={doc}
        filterIds={doc.filters.map(({ id }) => id)}
        filters={filtersFromParams(doc.filters, await searchParams)}
      />
    </main>
  );
}
