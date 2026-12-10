// The React context behind the `SectionContext` contract. Sections provide it; headings read it.
import { createContext } from "react";
import type { SectionContext } from "./contracts.ts";

/** The default is "outside any section". */
export const SectionReactContext = createContext<SectionContext>({ numberPath: [], depth: 0 });
