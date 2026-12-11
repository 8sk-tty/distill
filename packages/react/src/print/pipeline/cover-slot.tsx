// Mount point of the report cover (ADR 0002 D-1 `report.cover`) and the page numbers (D-4
// `report.pageNumbers`). `RendererBody` mounts it at the top of every print tree and never on screen;
// the cover itself draws nothing on the Ctrl+P path.
import type { Meta, ReportOptions } from "@8sk-tty/distill-schema";
import type { ReactNode } from "react";
import type { Messages } from "../../internal/contracts.ts";
import type { Formatters } from "../../types.ts";
import { ReportCover } from "../cover/index.tsx";

export interface ReportCoverSlotProps {
  meta: Meta;
  /** `report.cover` decides whether there is a cover. */
  report: ReportOptions | undefined;
  formatters: Formatters;
  messages: Messages;
}

export function ReportCoverSlot(props: ReportCoverSlotProps): ReactNode {
  return <ReportCover {...props} />;
}
