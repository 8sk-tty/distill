// Mount point of the report cover (ADR 0002 D-1 `report.cover`). `RendererBody` mounts it at the top
// of every print tree (print button, `target="print"`, Ctrl+P) and never on screen.
import type { Meta, ReportOptions } from "@8sk-tty/distill-schema";
import type { ReactNode } from "react";
import type { Messages } from "../../internal/contracts.ts";
import type { Formatters } from "../../types.ts";

export interface ReportCoverSlotProps {
  meta: Meta;
  /** `report.cover` decides whether there is a cover. */
  report: ReportOptions | undefined;
  formatters: Formatters;
  messages: Messages;
}

/** Renders nothing until the cover exists. */
export function ReportCoverSlot(_props: ReportCoverSlotProps): ReactNode {
  return null;
}
