// Host fixture "tw4" (T2.7): host chrome styled by Tailwind v4 utilities + the same Distill document, with the
// stylesheet order switched from the URL. Consumes the BUILT package (dist), so run `pnpm build` first.
//
//   ?order=before|after   Distill's styles.css is placed before / after the host's own CSS (default: before)
//   ?distill=0            host chrome only (baseline for "host unchanged")
//   ?page=dashboard|table clean/kpi-dashboard (default) or clean/monthly-report (table with a ref resolver)
//   ?layers=adr           adds ADR 0003's recommended `@layer theme, base, components, distill, utilities;` first
//
// How the order is made faithful: the host CSS is the static <link href="/host.css"> in index.html (Tailwind CLI output,
// like a real app's compiled CSS). Distill's built styles.css is imported as a string (`?inline`) and inserted as a
// <style> element right before that <link> ("before") or after it ("after"). The cascade only looks at document order
// of the sheets, so this is the same as an app importing the two stylesheets in that order. A dynamic `import()` of the
// CSS could not do "before": Vite appends imported CSS at the end of <head>, after the static <link>.
import { DistillRenderer, type Resolver } from "@8sk-tty/distill";
import distillCss from "@8sk-tty/distill/styles.css?inline";
import type { Column } from "@8sk-tty/distill-schema";
import { createRoot } from "react-dom/client";
import { mockResolver, samples } from "../../../../apps/playground/src/samples.ts";

const params = new URLSearchParams(location.search);
const order = params.get("order") === "after" ? "after" : "before";
const withDistill = params.get("distill") !== "0";
const page = params.get("page") === "table" ? "table" : "dashboard";
const adrLayers = params.get("layers") === "adr";
const sampleName = page === "table" ? "clean/monthly-report" : "clean/kpi-dashboard";
const doc = samples[sampleName];

/**
 * Resolves once the host stylesheet is loaded and non-empty; rejects otherwise, so a missing or failed host stylesheet fails the run
 * (the host then never sets data-host-ready) instead of being measured as "no host CSS". The non-empty check matters: vite's dev
 * server answers a missing /host.css with index.html (200), which fires `load`, not `error`, and parses to an empty sheet.
 */
function sheetLoaded(link: HTMLLinkElement): Promise<void> {
  const check = (): void => {
    if (!link.sheet || link.sheet.cssRules.length === 0)
      throw new Error(`host stylesheet is missing or empty: ${link.href}`);
  };
  if (link.sheet) return Promise.resolve().then(check);
  return new Promise((resolve, reject) => {
    link.addEventListener(
      "load",
      () => {
        try {
          check();
          resolve();
        } catch (error) {
          reject(error);
        }
      },
      { once: true },
    );
    link.addEventListener(
      "error",
      () => reject(new Error(`host stylesheet failed to load: ${link.href}`)),
      { once: true },
    );
  });
}

async function placeStyles(): Promise<void> {
  const html = document.documentElement;
  const hostLink = document.querySelector<HTMLLinkElement>(
    'link[rel="stylesheet"][href="/host.css"]',
  );
  if (!hostLink) throw new Error("host stylesheet link missing");
  await sheetLoaded(hostLink);
  if (adrLayers) {
    const layers = document.createElement("style");
    layers.dataset.hostLayers = "adr";
    layers.textContent = "@layer theme, base, components, distill, utilities;";
    document.head.prepend(layers);
  }
  if (withDistill) {
    const style = document.createElement("style");
    style.dataset.distillCss = "";
    style.textContent = distillCss;
    if (order === "before") hostLink.before(style);
    else document.head.append(style);
  }
  html.dataset.hostOrder = withDistill ? order : "none";
  html.dataset.hostPage = page;
  document.querySelector(".host-header")?.setAttribute("data-host", "header");
}

/** Same resolver wiring as the e2e page (apps/playground/src/e2e/main.tsx), without the probe. */
function resolversFor(): Record<string, Resolver> {
  const out: Record<string, Resolver> = {};
  const datasets =
    (
      doc as {
        datasets?: Record<string, { type?: string; sourceKey?: string; columns?: Column[] }>;
      }
    ).datasets ?? {};
  for (const ds of Object.values(datasets)) {
    if (ds.type === "ref" && ds.sourceKey) out[ds.sourceKey] = mockResolver(ds.columns ?? [], 40);
  }
  return out;
}

function Chrome() {
  return (
    <section data-host="chrome" className="mx-4 mb-4">
      <h2
        data-host="heading"
        className="mb-3 border-b border-rose-500 pb-2 text-2xl leading-tight font-semibold text-violet-700"
      >
        Host heading
      </h2>
      <p data-host="text" className="my-2 text-sm tracking-wide text-slate-600">
        Host paragraph with Tailwind v4 utility classes.
      </p>
      <button
        data-host="button"
        type="button"
        className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white shadow-md outline outline-2 outline-offset-2 outline-sky-500"
      >
        Host button
      </button>
      <div
        data-host="card"
        className="my-3 rounded-xl border border-amber-400 bg-amber-50 p-4 shadow-sm"
      >
        Host card
      </div>
      <table data-host="table" className="w-full border-collapse border border-slate-400 text-left">
        <thead>
          <tr>
            <th className="border border-slate-300 bg-slate-100 px-3 py-1 font-bold">Host th</th>
            <th className="border border-slate-300 bg-slate-100 px-3 py-1 font-bold">Host th 2</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="border border-slate-300 px-3 py-1">Host td</td>
            <td className="border border-slate-300 px-3 py-1">Host td 2</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

function App() {
  return (
    <>
      <Chrome />
      {withDistill ? (
        // Fixed content width, equal to `width=960` on the e2e page (the reference), so the layout tier is the same.
        <div data-host="distill-wrap" style={{ width: 960 }}>
          <DistillRenderer document={doc} resolvers={resolversFor()} />
        </div>
      ) : null}
    </>
  );
}

void placeStyles()
  .then(async () => {
    // `?page=registry` shows the copied registry items instead; every other URL is the page above.
    const Page =
      params.get("page") === "registry" ? (await import("./registry-page.tsx")).RegistryPage : App;
    createRoot(document.getElementById("root") as HTMLElement).render(<Page />);
    document.documentElement.dataset.hostReady = "true";
  })
  .catch((error: unknown) => {
    document.documentElement.dataset.hostError = String(error);
    console.error(error);
  });
