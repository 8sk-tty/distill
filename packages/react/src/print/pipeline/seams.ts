// STUB (stage 0). Owner from stage 2: T2.1. The renderer already calls these (PrintSeams).
import { useEffect } from "react";
import { ATTR, type UsePrintingMarker, type UsePrintPipeline } from "../../internal/contracts.ts";

export const usePrintPipeline: UsePrintPipeline = () => ({ print: async () => {}, portal: null });

export const usePrintingMarker: UsePrintingMarker = (active) => {
  useEffect(() => {
    if (!active) return;
    document.documentElement.setAttribute(ATTR.printing, "");
    return () => document.documentElement.removeAttribute(ATTR.printing);
  }, [active]);
};
