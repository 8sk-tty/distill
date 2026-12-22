import { createContext } from "react";
import type { SlideScopeLookup } from "../internal/contracts.ts";

/**
 * Feeds `BlockEnvironment.slide`: each block frame looks its own node up here. The stage wraps each
 * slide in a provider; outside one there is no scope.
 */
export const SlideScopeContext = createContext<SlideScopeLookup | undefined>(undefined);
