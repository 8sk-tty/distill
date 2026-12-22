/**
 * The one pending jump of a table of contents. A newer choice, a document with other content or
 * unmounting cancels it. A host may pass an equal document as a new object on every render, so a new
 * identity alone cancels nothing.
 */
import type { ParsedDocument } from "@8sk-tty/distill-schema";
import { useEffect, useRef } from "react";
import { stableStringify } from "../renderer/state.ts";
import { jumpWhenOpen } from "./jump.ts";

export function useTocJump(
  document: ParsedDocument,
): (root: Pick<Document, "getElementById">, domId: string | undefined) => void {
  const pending = useRef<{ document: ParsedDocument; cancel: () => void } | undefined>(undefined);
  useEffect(() => {
    const jump = pending.current;
    if (!jump || jump.document === document) return;
    // Compared only while a jump waits: serialising a large document is not free.
    if (stableStringify(jump.document) === stableStringify(document)) jump.document = document;
    else {
      jump.cancel();
      pending.current = undefined;
    }
  }, [document]);
  useEffect(() => () => pending.current?.cancel(), []);
  return (root, domId) => {
    pending.current?.cancel();
    if (domId === undefined) return;
    const done = () => {
      pending.current = undefined;
    };
    pending.current = { document, cancel: jumpWhenOpen(root, domId, done) };
  };
}
