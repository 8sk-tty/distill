// Bare page for the print e2e specs. URL parameters: ?fixture=<name> (optional theme=default|shadcn), and
// sample=clean/<name> for the "sample-button" fixture (the sample of samples/ it prints, inline data only).
// Fixtures: ./fixtures.ts (print pipeline) merged with every ./css/*.tsx module (print CSS),
// each of which exports `fixtures: Record<string, () => ReactElement>`.
import "@8sk-tty/distill/styles.css";
import { StrictMode, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { fixtures as pipelineFixtures } from "./fixtures.ts";

type Fixtures = Record<string, () => ReactElement>;

const cssModules = import.meta.glob<{ fixtures: Fixtures }>("./css/*.tsx", { eager: true });
const fixtures: Fixtures = Object.assign(
  {},
  pipelineFixtures,
  ...Object.values(cssModules).map((m) => m.fixtures),
);

const name = new URLSearchParams(location.search).get("fixture") ?? "";
const fixture = Object.hasOwn(fixtures, name) ? fixtures[name] : undefined;

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>{fixture ? fixture() : <p>unknown fixture: {name}</p>}</StrictMode>,
);
