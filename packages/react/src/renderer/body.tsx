import type { ParsedDocument } from "@8sk-tty/distill-schema";
import type { ReactNode } from "react";
import { FilterBar } from "../filters/bar.tsx";
import { FilterSummary } from "../filters/summary.tsx";
import type { Messages, RenderContextValue } from "../internal/contracts.ts";
import { visibleNodes } from "../layout/index.ts";
import { ReportCoverSlot } from "../print/pipeline/cover-slot.tsx";
import type { DistillState, Formatters, Tier } from "../types.ts";
import { Banner } from "../ui/index.tsx";
import { BlockFrame } from "./block-frame.tsx";
import { DocumentNotice } from "./document-notices.tsx";
import { SlidesView } from "./slides-view.tsx";
import { PrintToc, ScreenToc } from "./toc.tsx";
import { useRenderContext } from "./context.ts";
import { useInternals } from "./internals.ts";
import { rootWidth } from "./root.ts";

export interface FilterBarSlotProps {
  document: ParsedDocument;
  /** Current filter values; absent when the document has no filters. */
  values: DistillState["filters"];
  setFilter: RenderContextValue["setFilter"];
  /** Used by "Clear all"; without it the bar calls `setFilter` once per filter. */
  setFilters?: RenderContextValue["setFilters"];
  tier: Tier;
  formatters: Formatters;
  messages: Messages;
}

/** Mount point of the filter bar: above the root, on screen, outside report mode. */
export function FilterBarSlot(props: FilterBarSlotProps): ReactNode {
  return <FilterBar {...props} />;
}

export interface ConditionSummarySlotProps {
  document: ParsedDocument;
  values: DistillState["filters"];
  formatters: Formatters;
  messages: Messages;
}

/** Mount point of the applied-filter summary: takes the place of the bar in report mode and print. */
export function ConditionSummarySlot(props: ConditionSummarySlotProps): ReactNode {
  return <FilterSummary {...props} />;
}

/**
 * The document as one tree: the report cover (print only, not slides), the table of contents
 * (report only; `toc={false}` leaves the printed one out), the `minRenderer` banner, the filter bar
 * or its summary, then the root frames (`SlidesView` in slides). The screen root and the print copy
 * both render this, each under its own `RenderContext` (mode / target / tier), so what
 * `target="print"` shows is what the print pipeline shows.
 */
export function RendererBody({ toc = true }: { toc?: boolean }) {
  const ctx = useRenderContext();
  const { minRendererNeeded } = useInternals();
  const messages = ctx.messages;
  const summaryReplacesBar = ctx.mode === "report" || ctx.target === "print";
  // Printed slides say them on a page of their own (slides/deck.tsx).
  const documentNotices = !(ctx.mode === "slides" && ctx.target === "print");
  return (
    <>
      {ctx.target === "print" && ctx.mode !== "slides" && (
        <ReportCoverSlot
          meta={ctx.document.meta}
          report={ctx.document.report}
          formatters={ctx.formatters}
          messages={messages}
        />
      )}
      {toc && ctx.mode === "report" && ctx.target === "print" && <PrintToc />}
      {minRendererNeeded !== undefined && (
        <Banner tone="warning">
          {messages.rendererTooOld.replace("{version}", minRendererNeeded)}
        </Banner>
      )}
      {summaryReplacesBar ? (
        <ConditionSummarySlot
          document={ctx.document}
          values={ctx.state.filters}
          formatters={ctx.formatters}
          messages={messages}
        />
      ) : (
        <FilterBarSlot
          document={ctx.document}
          values={ctx.state.filters}
          setFilter={ctx.setFilter}
          setFilters={ctx.setFilters}
          tier={ctx.tier}
          formatters={ctx.formatters}
          messages={messages}
        />
      )}
      {ctx.mode === "report" && ctx.target === "screen" && <ScreenToc />}
      {documentNotices && <DocumentNotice kind="filtersDropped" />}
      {/* R3: the root is filtered too, so a hidden root never mounts a frame. */}
      {ctx.mode === "slides" ? (
        <SlidesView
          nodes={visibleNodes([ctx.document.root], ctx.mode, ctx.tier, ctx.state.filters)}
        />
      ) : (
        visibleNodes([ctx.document.root], ctx.mode, ctx.tier, ctx.state.filters).map((n) => (
          <BlockFrame key={n.path} node={n} width={rootWidth(ctx.mode, ctx.tier)} />
        ))
      )}
      {documentNotices && <DocumentNotice kind="blocksTruncated" />}
    </>
  );
}
