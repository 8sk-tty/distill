// What a chart does when one of its marks is operated (design v1/m5.md 3.1, 3.4): it writes the cross-filter first,
// then calls the host's `onBlockClick`. It also gives the selection the marks show and the text a screen reader hears.
import type { Row } from "@8sk-tty/distill-schema";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { filtersWithOptions } from "../../filters/options.ts";
import { useBlockClick } from "../../renderer/block-click.ts";
import { RenderContext } from "../../renderer/context.ts";
import type { ChartAdapterProps } from "./adapter.ts";
import {
  chartClickEvent,
  crossFilterWrite,
  selectedValuesIn,
  selectionFilter,
  type MarkDatum,
} from "./cross-filter.ts";

type MarkProps = Pick<
  ChartAdapterProps,
  "selectedValue" | "selectedValues" | "selectedField" | "toggles" | "onMarkClick"
>;

export function useMarkClick(
  blockId: string,
  blockProps: unknown,
  x: string,
  rows: readonly Readonly<Row>[],
): { props: MarkProps; status: string | undefined } {
  const context = useContext(RenderContext);
  const blockClick = useBlockClick();
  const spec = (blockProps as { crossFilter?: { filter?: unknown; field?: unknown } } | undefined)
    ?.crossFilter;
  const filterId = typeof spec?.filter === "string" ? spec.filter : undefined;
  const field = typeof spec?.field === "string" ? spec.field : x;
  const document = context?.document;
  // read only for a chart that writes a filter
  const filters = useMemo(
    () => (document && filterId !== undefined ? filtersWithOptions(document) : undefined),
    [document, filterId],
  );
  const filter = filterId === undefined ? undefined : selectionFilter(filters, filterId);
  const current = filterId === undefined ? undefined : context?.state.filters?.[filterId];
  const operable =
    context?.target === "screen" && (filter !== undefined || blockClick !== undefined);
  const [status, setStatus] = useState("");

  // One function for the life of the chart: the adapter's draw would start anew with another one (m6.md:188).
  const latest = useRef({ context, blockClick, filters, filter, current, field });
  useEffect(() => {
    latest.current = { context, blockClick, filters, filter, current, field };
  });
  const onMarkClick = useCallback(
    (datum: MarkDatum) => {
      const now = latest.current;
      if (now.context === null) return;
      if (now.filter !== undefined) {
        const written = crossFilterWrite(
          now.filters,
          now.filter.id,
          now.current,
          datum.row[now.field],
        );
        if (written.diagnostic !== undefined) now.context.report(written.diagnostic);
        if (written.value !== undefined) {
          now.context.setFilter(now.filter.id, written.value);
          const { label, id } = now.filter;
          const added = written.added;
          setStatus(
            added === undefined
              ? ""
              : now.context.messages.crossFilterApplied
                  .replace("{label}", () => label ?? id)
                  .replace("{value}", () => added),
          );
        }
      }
      now.blockClick?.(
        chartClickEvent(blockId, {
          row: datum.row,
          field: datum.field,
          native: datum.native ?? new MouseEvent("click"),
        }),
      );
    },
    [blockId],
  );

  const selected = useMemo(
    () => selectedValuesIn(rows, field, filter, current),
    [rows, field, filter, current],
  );
  return {
    props: {
      ...(selected === undefined ? {} : { selectedValues: selected, selectedField: field }),
      ...(selected?.length === 1 ? { selectedValue: selected[0]! } : {}),
      ...(operable ? { onMarkClick, toggles: filter !== undefined } : {}),
    },
    status: filter !== undefined && context?.target === "screen" ? status : undefined,
  };
}
