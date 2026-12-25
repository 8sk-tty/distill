// The page of e2e/tests/m9-limits.spec.ts: the renderer with the `limits` of the URL, which the playground's pages
// do not take. The spec serves the HTML with page.route and the playground's dev server serves this file (`/@fs`).
// Plain JavaScript. React cannot be resolved from this directory, so it is imported from the url the dev server
// gave a playground page: the same instance the renderer gets.
// `?doc=<path>` the document, `?limits=<json>`, `?mode=`, `?target=`. `#print-button` calls the handle's print().
import { DistillRenderer } from "../../../packages/react/src/index.ts";
import "../../../packages/react/dist/styles.css";

const playground = await (await fetch("/src/e2e/slides-gaps.tsx")).text();
const dependency = async (name) => {
  const url = new RegExp(`"([^"]*/deps/${name}\\.js[^"]*)"`).exec(playground)[1];
  return (await import(/* @vite-ignore */ url)).default;
};
const { createElement, createRef, Fragment } = await dependency("react");
const { createRoot } = await dependency("react-dom_client");

const params = new URLSearchParams(location.search);
window.__limits = { codes: [] };
const urlHandler = async ({ url }) => (await fetch(url)).json();
const handle = createRef();
const doc = await (await fetch(params.get("doc"))).json();

createRoot(document.getElementById("root")).render(
  createElement(
    Fragment,
    null,
    createElement(
      "button",
      { id: "print-button", type: "button", onClick: () => handle.current.print() },
      "Print",
    ),
    createElement(DistillRenderer, {
      ref: handle,
      document: doc,
      mode: params.get("mode") ?? "dashboard",
      target: params.get("target") ?? "screen",
      limits: JSON.parse(params.get("limits") ?? "{}"),
      urlHandler,
      allowedUrls: ["https://data.example.test/"],
      csvExport: true,
      readyTimeout: 60_000,
      onError: (event) => {
        for (const d of event.diagnostics ?? []) window.__limits.codes.push(d.code);
      },
    }),
  ),
);
