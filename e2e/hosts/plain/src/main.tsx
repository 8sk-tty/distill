// Host fixture "plain" (T2.7): host chrome styled by plain CSS (public/host.css + src/host-extra.css) + the same Distill
// document, with the stylesheet order switched from the URL. Consumes the BUILT package (dist), so run `pnpm build` first.
//
//   ?order=before|after   Distill's styles.css is placed before / after the host's own CSS (default: before)
//   ?distill=0            host chrome only (baseline for "host unchanged")
//   ?page=dashboard|table clean/kpi-dashboard (default) or clean/monthly-report (table with a ref resolver)
//   ?layers=adr           adds ADR 0003's recommended `@layer theme, base, components, distill, utilities;` first
//
// How the order is made faithful: the host CSS is the static <link href="/host.css"> in index.html plus an inline <style>
// with the extra chrome rules (both are "the host's own CSS" and stay together). Distill's built styles.css is imported as a
// string (`?inline`) and inserted as a <style> element right before the <link> ("before") or after the extra <style>
// ("after"). The cascade only looks at document order of the sheets, so this is the same as an app importing the two
// stylesheets in that order. A dynamic `import()` of the CSS could not do "before": Vite appends imported CSS at the end
// of <head>, after the static <link>.
import { DistillRenderer, type Resolver } from "@8sk-tty/distill";
import distillCss from "@8sk-tty/distill/styles.css?inline";
import type { Column } from "@8sk-tty/distill-schema";
import { createRoot } from "react-dom/client";
import { mockResolver, samples } from "../../../../apps/playground/src/samples.ts";
import hostExtraCss from "./host-extra.css?inline";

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
  const extra = document.createElement("style");
  extra.dataset.hostExtra = "";
  extra.textContent = hostExtraCss;
  hostLink.after(extra);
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
    else extra.after(style);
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
    <section data-host="chrome" className="host-chrome">
      <h2 data-host="heading" className="host-heading">
        Host heading
      </h2>
      <p data-host="text" className="host-text">
        Host paragraph styled by plain CSS.
      </p>
      <button data-host="button" type="button" className="host-button">
        Host button
      </button>
      <div data-host="card" className="host-card">
        Host card
      </div>
      <table data-host="table" className="host-table">
        <thead>
          <tr>
            <th>Host th</th>
            <th>Host th 2</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Host td</td>
            <td>Host td 2</td>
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

void placeStyles().then(
  () => {
    createRoot(document.getElementById("root") as HTMLElement).render(<App />);
    document.documentElement.dataset.hostReady = "true";
  },
  (error: unknown) => {
    document.documentElement.dataset.hostError = String(error);
    console.error(error);
  },
);
