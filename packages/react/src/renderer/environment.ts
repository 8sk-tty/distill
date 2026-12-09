import { createContext, useContext } from "react";
import type { BlockEnvironment, UseBlockEnvironment } from "../internal/contracts.ts";

export const BlockEnvironmentContext = createContext<BlockEnvironment | null>(null);

export const useBlockEnvironment: UseBlockEnvironment = () => {
  const env = useContext(BlockEnvironmentContext);
  if (!env)
    throw new Error("useBlockEnvironment is only for built-in blocks inside <DistillRenderer>");
  return env;
};
