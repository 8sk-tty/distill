"use client";
// `url` datasets: the library never fetches. It asks the host's `urlHandler`, and only for a URL that
// `allowedUrls` accepts.
import { DistillRenderer, type UrlRequest, type UrlResult } from "@8sk-tty/distill";

declare global {
  interface Window {
    /**
     * What the demo's e2e spec reads: the URLs `urlHandler` got and the reported codes. A spec that
     * sets `hold` before the page loads keeps the call unanswered until that promise resolves.
     */
    __distillUrlDemo?: { urls: string[]; codes: string[]; hold?: Promise<void> };
  }
}

const demo = () => (window.__distillUrlDemo ??= { urls: [], codes: [] });

// Your app fetches here (with its own credentials and redirect policy) and returns the rows.
// The demo answers with fixed rows so that it runs without a network.
const urlHandler = async ({ url }: UrlRequest): Promise<UrlResult> => {
  demo().urls.push(url);
  await demo().hold;
  return {
    rows: [
      { region: "East", sales: 120 },
      { region: "West", sales: 95 },
      { region: "North", sales: 40 },
    ],
  };
};
const allowedUrls = ["https://data.example.com/reports/"];

export function UrlView({ document }: { document: unknown }) {
  return (
    <DistillRenderer
      document={document}
      urlHandler={urlHandler}
      allowedUrls={allowedUrls}
      onError={(event) => {
        if (event.kind === "diagnostics") {
          demo().codes.push(...event.diagnostics.map((d) => d.code));
        }
      }}
    />
  );
}
