import type { ReactNode } from "react";

/**
 * `pagePreview` (m4.md 3.7): around the body of a report on screen. A stub: the body unchanged.
 * `enabled` is true only for mode "report" on screen with the prop set.
 */
export function PagePreview({ children }: { enabled: boolean; children: ReactNode }): ReactNode {
  return children;
}
