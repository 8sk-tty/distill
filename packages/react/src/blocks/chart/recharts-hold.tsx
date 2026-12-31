// Reads Recharts for a document that needs it and keeps `onReady` back until then (docs/design/v1/m10-rc7.md 2.2).
import { useLazyPart } from "../../lazy/use-lazy-part.ts";
import { useReadinessHold } from "../../ready/index.tsx";
import { rechartsPart } from "./recharts-lazy.ts";

/**
 * Mounted once per readiness wait (`key` = its generation key), so that each wait registers its own hold in the commit
 * that starts it, and tries again after a failure.
 */
export function RechartsHold() {
  const { status } = useLazyPart(rechartsPart);
  useReadinessHold("chart-drawing", status === "idle" || status === "loading");
  return null;
}
