/**
 * The one pending jump of a table of contents. A newer choice or unmounting cancels it, and so does a
 * document in which the chosen section no longer has the same DOM id. Any other new document leaves it
 * waiting. The cancels run in layout effects, so no frame can run between a replacing commit and them.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { jumpWhenOpen } from "./jump.ts";

// useLayoutEffect warns on the server in React 18; effects do not run there anyway.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function useTocJump(
  blockDomId: (sectionId: string) => string | undefined,
): (root: Pick<Document, "getElementById">, sectionId: string) => void {
  const pending = useRef<{ sectionId: string; domId: string; cancel: () => void } | undefined>(
    undefined,
  );
  useIsomorphicLayoutEffect(() => {
    const jump = pending.current;
    if (!jump || blockDomId(jump.sectionId) === jump.domId) return;
    jump.cancel();
    pending.current = undefined;
  }, [blockDomId]);
  useIsomorphicLayoutEffect(() => () => pending.current?.cancel(), []);
  return (root, sectionId) => {
    pending.current?.cancel();
    const domId = blockDomId(sectionId);
    if (domId === undefined) return;
    const done = () => {
      pending.current = undefined;
    };
    pending.current = { sectionId, domId, cancel: jumpWhenOpen(root, domId, done) };
  };
}
