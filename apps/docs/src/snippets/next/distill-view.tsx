"use client";

import { DistillRenderer } from "@8sk-tty/distill";

export function DistillView({ document }: { document: unknown }) {
  return <DistillRenderer document={document} />;
}
