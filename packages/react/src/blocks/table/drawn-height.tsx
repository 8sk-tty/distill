// How tall the body of a `ref` table was drawn last. A later load (new sort or filter) takes that
// height, so that the table does not shrink to the skeleton of the first load (m8.md 3.1).
import { useLayoutEffect, useState, type ReactNode } from "react";

export interface DrawnHeight {
  /** `undefined` until the body was drawn once. */
  height: number | undefined;
  /** For the element around a drawn body. */
  ref(node: HTMLElement | null): void;
}

export function useDrawnHeight(): DrawnHeight {
  const [node, ref] = useState<HTMLElement | null>(null);
  const [height, setHeight] = useState<number>();
  // Read after layout, never during render; rows that arrive later resize the element.
  useLayoutEffect(() => {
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

/** A drawn body, measured. The loading skeleton is never inside: it would be taken as drawn. */
export function Drawn({
  drawn,
  children,
}: {
  drawn?: DrawnHeight | undefined;
  children: ReactNode;
}) {
  return <div ref={drawn?.ref}>{children}</div>;
}
