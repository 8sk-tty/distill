// Slides: every table is fetched before the deck is planned, also the one on a later slide.
import { InitialView } from "../initial-view";
import { demoOrders } from "../orders";
import { prefetch } from "../prefetch";
import doc from "./document.json";

export const dynamic = "force-dynamic";

export default async function InitialSlidesPage() {
  const initialData = await prefetch(doc, "slides", { orders: demoOrders });
  return (
    <main style={{ padding: 16 }}>
      <InitialView document={doc} initialData={initialData} mode="slides" />
    </main>
  );
}
