"use client";
import { useCallback } from "react";
import { DistillRenderer, type DistillState, type FilterState } from "@8sk-tty/distill";
import { writeFilterParams } from "./filter-params";
import { orders } from "./orders";

const resolvers = { orders };

export function FiltersView({
  document,
  filterIds,
  filters,
}: {
  document: unknown;
  /** The ids of the document's filters: only their parameters are written to the URL. */
  filterIds: string[];
  /** The filters of the URL the page was opened with; they win over the document's defaults. */
  filters: FilterState;
}) {
  // `replaceState` changes the address bar without a navigation or a new history entry.
  const writeUrl = useCallback(
    (state: DistillState) => {
      const url = new URL(window.location.href);
      writeFilterParams(url.searchParams, filterIds, state.filters ?? {});
      window.history.replaceState(null, "", url);
    },
    [filterIds],
  );

  return (
    <DistillRenderer
      // `defaultState` is read only when the renderer mounts. A navigation to another
      // `/filters?f.…` (a <Link>, `router.push`) gives this page new `filters`; the key mounts the
      // renderer again, so they apply. The key is made of the filters the server gave, not of the
      // live ones: `replaceState` above does not make the server render again, so a change the user
      // makes never changes the key (no remount, no lost focus).
      key={JSON.stringify(filters)}
      document={document}
      resolvers={resolvers}
      defaultState={{ filters }}
      onStateChange={writeUrl}
    />
  );
}
