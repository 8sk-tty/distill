import type { ReactNode } from "react";
import { Preview } from "../preview/preview.tsx";

/**
 * `pagePreview` (m4.md 3.7): the A4 pages of a report, ahead of the body. `enabled` is true only for mode
 * "report" on screen with the prop set. The body stays mounted in the same place (the stylesheet hides
 * it on screen), so Ctrl+P prints it as usual after the preview is gone.
 */
export function PagePreview({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}): ReactNode {
  return (
    <>
      {enabled ? <Preview /> : null}
      {children}
    </>
  );
}
