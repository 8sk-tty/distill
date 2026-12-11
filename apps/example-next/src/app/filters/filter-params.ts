// Filter values in the URL, one parameter per filter, named "f.<filter id>":
//   select, search   f.year=2025
//   multi_select     f.region=North&f.region=South
//   date_range       f.period=2025-04-01..2025-12-31   (either end may be left out)
// An empty parameter is a cleared filter: without it, a reload would bring the default back.
// Anyone can edit a URL; the renderer checks the values and drops the ones a filter cannot take.
import type { FilterState, FilterValue } from "@8sk-tty/distill";

const PREFIX = "f.";

/** Reads the values of the document's filters from Next's `searchParams`. */
export function filtersFromParams(
  filters: readonly { id: string; type: string }[],
  params: Record<string, string | string[] | undefined>,
): FilterState {
  return Object.fromEntries(
    filters.flatMap(({ id, type }) => {
      const raw = params[PREFIX + id];
      return raw === undefined ? [] : [[id, decode(type, [raw].flat())]];
    }),
  );
}

function decode(type: string, values: string[]): FilterValue {
  if (type === "multi_select") return values.filter((value) => value !== "");
  const value = values[0] ?? "";
  if (type !== "date_range") return value;
  const [from, to] = value.split("..");
  return { ...(from && { from }), ...(to && { to }) };
}

/**
 * Replaces the parameters of the document's filters (`ids`) with these values. Every other
 * parameter stays, even one that starts with "f." (a `?f.tab=2` of the host app).
 */
export function writeFilterParams(
  params: URLSearchParams,
  ids: readonly string[],
  filters: FilterState,
): void {
  for (const id of ids) params.delete(PREFIX + id);
  for (const [id, value] of Object.entries(filters)) {
    for (const text of encode(value)) params.append(PREFIX + id, text);
  }
}

function encode(value: FilterValue): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.length > 0 ? value : [""];
  return [value.from || value.to ? `${value.from ?? ""}..${value.to ?? ""}` : ""];
}
