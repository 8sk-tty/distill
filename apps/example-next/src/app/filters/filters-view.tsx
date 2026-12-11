"use client";
import { DistillRenderer, type DistillState, type FilterState } from "@8sk-tty/distill";
import { writeFilterParams } from "./filter-params";
import { orders } from "./orders";

const resolvers = { orders };

/** `replaceState` changes the address bar without a navigation or a new history entry. */
function writeUrl(state: DistillState) {
  const url = new URL(window.location.href);
  writeFilterParams(url.searchParams, state.filters ?? {});
  window.history.replaceState(null, "", url);
}

export function FiltersView({
  document,
  filters,
}: {
  document: unknown;
  /** The filters of the URL the page was opened with; they win over the document's defaults. */
  filters: FilterState;
}) {
  return (
    <DistillRenderer
      document={document}
      resolvers={resolvers}
      defaultState={{ filters }}
      onStateChange={writeUrl}
    />
  );
}
