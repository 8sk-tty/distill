// A dashboard whose ref table has its first rows fetched by this Server Component.
import doc from "../../../../../samples/clean/ref-table.json";
import { InitialView } from "./initial-view";
import { demoOrders } from "./orders";
import { prefetch } from "./prefetch";

export const dynamic = "force-dynamic";

export default async function InitialPage() {
  const initialData = await prefetch(doc, "dashboard", { orders: demoOrders });
  return (
    <main style={{ padding: 16 }}>
      <InitialView document={doc} initialData={initialData} mode="dashboard" />
    </main>
  );
}
