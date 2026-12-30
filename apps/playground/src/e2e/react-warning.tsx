// A list without keys, on purpose: React's development build warns about it on the console, its production build does
// not. e2e/tests/react-development.spec.ts expects the warning. URL: /react-warning.html
import { createElement } from "react";
import { createRoot } from "react-dom/client";

createRoot(document.getElementById("root") as HTMLElement).render(
  createElement("p", null, [createElement("i"), createElement("b")]),
);
