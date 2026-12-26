import { createContext } from "react";
import type { SlideScopeLookup } from "../internal/contracts.ts";
import type { OpenedWidth } from "../slides/table-width.ts";

/**
 * Feeds `BlockEnvironment.slide`: each block frame looks its own node up here. The stage wraps each
 * slide in a provider; outside one there is no scope.
 */
export const SlideScopeContext = createContext<SlideScopeLookup | undefined>(undefined);

/** Set around an item of an opened row: tables and repeats in it divide its planned width. */
export const SlideWidthContext = createContext<OpenedWidth | undefined>(undefined);
