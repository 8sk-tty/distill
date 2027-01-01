// How tall the body of a `ref` table was when it last showed rows. A later load (new sort or filter,
// retry) takes that height, so that the table does not shrink to the skeleton of the first load
// (m8.md 3.1). An error or an empty text is not measured.
import { useState, type ReactNode } from "react";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";

export interface DrawnHeight {
  /** `undefined` until rows were drawn once. */
  height: number | undefined;
  /** For the element around a body with rows. */
  ref(node: HTMLElement | null): void;
}

export function useDrawnHeight(): DrawnHeight {
  const [node, ref] = useState<HTMLElement | null>(null);
  const [height, setHeight] = useState<number>();
  // Read after layout, never during render; rows that arrive later resize the element.
  useIsomorphicLayoutEffect(() => {
    if (!node) return;
    const read = () => {
      // 0: not laid out (a hidden subtree), so nothing was drawn.
      if (node.offsetHeight > 0) setHeight(node.offsetHeight);
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return { height, ref };
}

/** A body, measured when `drawn` is given: the caller gives it for rows only. */
export function Drawn({
  drawn,
  children,
}: {
  drawn?: DrawnHeight | undefined;
  children: ReactNode;
}) {
  return <div ref={drawn?.ref}>{children}</div>;
}
