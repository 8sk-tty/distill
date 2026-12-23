// `url` datasets behind `allowedUrls`: one inside the list and one outside it.
import doc from "./document.json";
import { UrlView } from "./url-view";

export default function UrlPage() {
  return (
    <main style={{ padding: 16 }}>
      <UrlView document={doc} />
    </main>
  );
}
