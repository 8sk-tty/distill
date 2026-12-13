import { createElement, type ReactElement } from "react";
import { ButtonPrintPage, DirectPrintPage, MountPrintPage, SampleButtonPage } from "./pages.tsx";

// Fixtures of the print pipeline (T2.1). w-print-css adds its own under ./css/*.tsx.
export const fixtures: Record<string, () => ReactElement> = {
  "button-print": () => createElement(ButtonPrintPage),
  "mount-print": () => createElement(MountPrintPage),
  "direct-print": () => createElement(DirectPrintPage),
  "sample-button": () => createElement(SampleButtonPage),
};
