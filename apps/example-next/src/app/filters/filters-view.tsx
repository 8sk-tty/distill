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
  // The renderer gets the filters as a controlled `state`, so a <Link>, `router.refresh()` and
  // Back/Forward show the filters of the URL with no remount (a `key`, or `defaultState`, would be
  // read once and go stale, or reset the page). The state is the one the renderer last reported,
  // and a new address bar (`search` changes) replaces it.
  // Why not read the URL on every render: the user's own change is written with `replaceState`,
  // but `useSearchParams` shows it only a little later (after Next's router has handled it). A
  // change made in between would be built by the renderer from the old filters and take back the
  // one before it. So the page hands the renderer its own change at once, and the URL catches up.
  const search = useSearchParams().toString();
  const urlFilters = useMemo(
    () => filtersFromParams(filters, new URLSearchParams(search)),
    [filters, search],
  );
  // Switch and sort are not in the URL: the page keeps them with the filters.
  const [state, setState] = useState<DistillState>(() => ({
    switch: {},
    sort: {},
    filters: urlFilters,
  }));
  // The address bar is not the one this state was made for (a <Link>, Back/Forward, or the page's
  // own write arriving): show its filters. This is set during render, so the renderer never gets the
  // old filters with the new URL. `router.refresh()` does not change `search`, so it keeps what the
  // user typed.
  const [shownSearch, setShownSearch] = useState(search);
  if (search !== shownSearch) {
    setShownSearch(search);
    setState((current) => ({ ...current, filters: urlFilters }));
  }

  const ids = useMemo(() => filters.map(({ id }) => id), [filters]);
  // `replaceState` changes the address bar without a navigation or a new history entry. Only the
  // filters this change altered are written, on top of the URL as it is now: that URL can be newer
  // than `state` when the page has not caught up with an earlier write yet.
  const onStateChange = useCallback(
    (next: DistillState) => {
      const url = new URL(window.location.href);
      writeFilterParams(url.searchParams, ids, state.filters ?? {}, next.filters ?? {});
      window.history.replaceState(null, "", url);
      setState(next);
    },
    [ids, state],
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
