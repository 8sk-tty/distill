"use client";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  // The searches this page wrote that `useSearchParams` has not shown yet, oldest first. Next shows
  // them late, and an older one can arrive after a newer change: it is the page's own write, not a
  // new address bar, so it must not replace the filters (that would untick what the user just
  // ticked, and drop text typed in the search box). `onStateChange` appends each write; the layout
  // effect below drops what Next has shown, and what it skipped (it can show only the last of
  // several writes). A write back to the search already on screen makes `search` not change at all,
  // so `onStateChange` empties the list then: a stale entry would make a later <Link> to that URL
  // be ignored. The price: an older write that Next still commits after that is taken for a new
  // address bar, and the filters show it until Next commits the newer one.
  const written = useRef<string[]>([]);
  // The `search` on screen (the last committed one), for `onStateChange`.
  const shown = useRef(search);
  // The address bar is not the one this state was made for (a <Link>, Back/Forward): show its
  // filters. This is set during render, so the renderer never gets the old filters with the new
  // URL. `router.refresh()` does not change `search`, so it keeps what the user typed.
  const [shownSearch, setShownSearch] = useState(search);
  if (search !== shownSearch) {
    setShownSearch(search);
    if (!written.current.includes(search)) {
      setState((current) => ({ ...current, filters: urlFilters }));
    }
  }
  useLayoutEffect(() => {
    shown.current = search;
    // Everything up to the last `search` in the list has been shown or skipped (the page can write
    // the same search twice, and Next shows only the last). A `search` that is not in the list is a
    // new address bar: whatever the page had written is out of date.
    const at = written.current.lastIndexOf(search);
    written.current = at === -1 ? [] : written.current.slice(at + 1);
  }, [search]);

  // The filters the renderer builds its next change from, which is what a change is compared with.
  // The renderer takes them from the last committed `state` (and its own earlier change), not from
  // the last render, which React may have discarded: so this is set when a state is committed.
  const basis = useRef(state.filters ?? {});
  useLayoutEffect(() => {
    basis.current = state.filters ?? {};
  }, [state]);

  const ids = useMemo(() => filters.map(({ id }) => id), [filters]);
  // `replaceState` changes the address bar without a navigation or a new history entry. Only the
  // filters this change altered are written, on top of the newest URL the page has written: the
  // address bar itself can still show an older one while Next catches up.
  const onStateChange = useCallback(
    (next: DistillState) => {
      const url = new URL(window.location.href);
      const newest = written.current.at(-1);
      if (newest !== undefined) url.search = newest;
      const before = url.searchParams.toString();
      writeFilterParams(url.searchParams, ids, basis.current, next.filters ?? {});
      basis.current = next.filters ?? {};
      setState(next);
      // Switch and sort are not in the URL: nothing to write when no filter changed.
      const after = url.searchParams.toString();
      if (after === before) return;
      // A write back to the search on screen: `search` will not change, so nothing is left to wait
      // for and an older entry would never be dropped.
      if (after === shown.current) written.current = [];
      else written.current.push(after);
      window.history.replaceState(null, "", url);
    },
    [ids],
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
