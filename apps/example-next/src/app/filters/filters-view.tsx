"use client";
import {
  startTransition,
  useCallback,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "next/navigation";
import { DistillRenderer, type DistillState, type FilterState } from "@8sk-tty/distill";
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
  // read once and go stale, or reset the page).
  const search = useSearchParams().toString();
  const fromUrl = useMemo(
    () => filtersFromParams(filters, new URLSearchParams(search)),
    [filters, search],
  );
  // The filters shown are the URL's, with the user's own changes on top until Next has shown them.
  // Why not just the URL: the user's change is written with `replaceState`, but `useSearchParams`
  // shows it only a little later (Next's router commits it in a React transition). A change made in
  // between would be built by the renderer from the old filters and take back the one before it.
  // `useOptimistic` is that layer: `change` shows a filter change at once, and React drops it
  // in the commit of the transition it was made in. `onStateChange` makes the change in the same
  // transition as the `replaceState` (Next's router reports the new URL in that transition: it
  // dispatches while `replaceState` runs), so the layer goes away in the very commit that brings
  // the URL. It does not matter in which order Next shows the writes, or whether it skips some:
  // a write that has not been shown yet is still on top, and a navigation to any URL (a <Link>,
  // Back/Forward, even one equal to a write that is still on its way) is shown as it is, since
  // nothing here compares URLs to tell the page's own writes from a new address bar. The one
  // thing the user's newest change cannot survive is a newer navigation: Next's router drops a
  // <Link> that is still loading when the page writes the URL, so the user's change wins over it.
  // `useOptimistic` needs React 19 (this app's version). The library supports React 18.3, so a
  // React 18 host app that copies this page needs another way to keep the change on top.
  const [shown, change] = useOptimistic(fromUrl, (_fromUrl, next: FilterState) => next);
  // Switch and sort are not in the URL: the page keeps them next to the filters.
  const [rest, setRest] = useState<Pick<DistillState, "switch" | "sort">>({ switch: {}, sort: {} });
  const state = useMemo<DistillState>(() => ({ ...rest, filters: shown }), [rest, shown]);

  // The address bar for some filters: every parameter that is not a filter's is the live one (the
  // host app may have changed it), and every filter's is set from `values`, so the URL never depends
  // on what an earlier write or Next's own history updates left in the address bar.
  const urlFor = useCallback(
    (values: FilterState) => {
      const url = new URL(window.location.href);
      writeFilterParams(url.searchParams, filters, values);
      return url;
    },
    [filters],
  );
  // The search of the filters the user was last shown or handed (a write in this task counts too:
  // the renderer can report two changes before the page has rendered one of them), to tell a change
  // of the filters from a change of switch or sort, which are not in the URL.
  const newest = useRef("");
  useLayoutEffect(() => {
    newest.current = urlFor(shown).search;
  }, [shown, urlFor]);

  // `replaceState` changes the address bar without a navigation or a new history entry.
  const onStateChange = useCallback(
    (next: DistillState) => {
      setRest({ switch: next.switch, sort: next.sort });
      const values = next.filters ?? {};
      const url = urlFor(values);
      if (url.search === newest.current) return;
      newest.current = url.search;
      startTransition(() => {
        change(values);
        window.history.replaceState(null, "", url);
      });
    },
    [urlFor, change],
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
