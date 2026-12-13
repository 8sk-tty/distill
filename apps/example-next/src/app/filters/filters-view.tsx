"use client";
import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { DistillRenderer, type DistillState } from "@8sk-tty/distill";
import { filtersFromParams, writeFilterParams } from "./filter-params";
import { orders } from "./orders";

const resolvers = { orders };

export function FiltersView({
  document,
  filters,
}: {
  document: unknown;
  /** The document's filters: only their parameters are read from and written to the URL. */
  filters: { id: string; type: string; defaultValue?: unknown }[];
}) {
  // The address bar is the single source of the filter values. The renderer gets them as a
  // controlled `state`, so a <Link>, `router.refresh()` and Back/Forward show the filters of the URL
  // with no remount (a `key`, or `defaultState`, would be read once and go stale, or reset the page).
  // `useSearchParams` follows `replaceState`, which `onStateChange` uses for the user's own changes,
  // but a little later: `window.location` is new at once, `useSearchParams` after Next's router has
  // handled it. A change made in between is built by the renderer from the filters shown (the old
  // URL), so `onStateChange` writes only what that change altered, on top of the URL as it is now.
  const search = useSearchParams().toString();
  const urlFilters = useMemo(
    () => filtersFromParams(filters, new URLSearchParams(search)),
    [filters, search],
  );
  // Switch and sort are not in the URL: the page keeps them.
  const [local, setLocal] = useState<Pick<DistillState, "switch" | "sort">>({
    switch: {},
    sort: {},
  });
  const state = useMemo<DistillState>(
    () => ({ ...local, filters: urlFilters }),
    [local, urlFilters],
  );

  const ids = useMemo(() => filters.map(({ id }) => id), [filters]);
  // `replaceState` changes the address bar without a navigation or a new history entry.
  // `urlFilters` is what `next` was made from: the renderer reads the latest `onStateChange`.
  const onStateChange = useCallback(
    (next: DistillState) => {
      setLocal({ switch: next.switch, sort: next.sort });
      const url = new URL(window.location.href);
      writeFilterParams(url.searchParams, ids, urlFilters, next.filters ?? {});
      window.history.replaceState(null, "", url);
    },
    [ids, urlFilters],
  );

  return (
    <DistillRenderer
      document={document}
      resolvers={resolvers}
      state={state}
      onStateChange={onStateChange}
    />
  );
}
