// "One draw" of a chart adapter (docs/design/v1/m6.md 3.1): a change of any value prop or any format function starts
// a new one, with its own `onSettled`; an unrelated re-render does not. The Renderer also starts one when the size
// assigned to the block changes (index.tsx); another adapter component is another draw, and so is another list of
// `chartAdapters`.
import { useMemo, useState, type ComponentType } from "react";
import type { SettleStatus } from "../../types.ts";
import type { ChartAdapterProps } from "./adapter.ts";

const ids = new WeakMap<object, number>();
let lastId = 0;

/** A number per object, never used twice. */
export function idOf(o: object): number {
  let id = ids.get(o);
  if (id === undefined) {
    id = ++lastId;
    ids.set(o, id);
  }
  return id;
}

/**
 * The identity of what one draw shows: the component that draws, values by content, functions and the rows by
 * identity. `onMarkClick` is not part of it: it changes what a click does, not what is drawn.
 */
export function drawKey(
  props: Omit<ChartAdapterProps, "onSettled">,
  component?: ComponentType<ChartAdapterProps>,
): string {
  const values = JSON.stringify(props, (key, value: unknown) => {
    if (key === "onMarkClick") return undefined;
    if (typeof value === "function") return `fn:${idOf(value)}`;
    if (key === "rows") return `rows:${idOf(value as object)}`;
    return value;
  });
  return component === undefined ? values : `${idOf(component)}:${values}`;
}

/**
 * The current draw (`key` from `drawKey`; undefined while nothing is drawn) with its own `onSettled`, and the status
 * it has reported. A call from an older draw changes nothing: draw ids only grow.
 */
export function useDraw(key: string | undefined): {
  draw: { onSettled: (status: SettleStatus) => void } | undefined;
  status: SettleStatus | undefined;
} {
  const [settled, setSettled] = useState<{ id: number; status: SettleStatus } | undefined>(
    undefined,
  );
  const draw = useMemo(() => {
    if (key === undefined) return undefined;
    const id = ++lastId;
    const onSettled = (status: SettleStatus) =>
      setSettled((prev) => (prev !== undefined && prev.id > id ? prev : { id, status }));
    return { id, onSettled };
  }, [key]);
  return { draw, status: settled?.id === draw?.id ? settled?.status : undefined };
}
