// Filter values in the URL, named "f.<filter id>":
//   select, search   f.year=2025
//   multi_select     f.region=North&f.region=South
//   date_range       f.period=2025-04-01..2025-12-31   (either end may be left out)
// A filter at its default value has no parameter. A cleared filter that has a default gets an
// empty parameter (without it, a reload would bring the default back); one without a default gets
// none.
// Anyone can edit a URL; the renderer checks the values and drops the ones a filter cannot take.
import type { FilterState, FilterValue } from "@8sk-tty/distill";

const PREFIX = "f.";

/**
 * The values of the document's filters for a URL. A filter without a parameter gets the document's
 * `defaultValue`: the renderer does not add defaults to a `state` you pass it, it takes the object
 * as it is.
 */
export function filtersFromParams(
  filters: readonly { id: string; type: string; defaultValue?: unknown }[],
  params: URLSearchParams,
): FilterState {
  return Object.fromEntries(
    filters.flatMap(({ id, type, defaultValue }) => {
      if (params.has(PREFIX + id)) return [[id, decode(type, params.getAll(PREFIX + id))]];
      return defaultValue === undefined ? [] : [[id, defaultValue as FilterValue]];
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
 * Sets the parameters of the document's filters in `params` to `values`: the URL is a function of
 * the filters alone, whatever it held before. A filter whose value says what a missing parameter
 * says (nothing, or its default) gets no parameter. A cleared filter that has a default (an empty
 * value, or no value at all: the renderer drops the key when the last value goes) gets an empty
 * one, or a reload would bring the default back. Every other parameter stays, even one that
 * starts with "f." (a `?f.tab=2` of the host app).
 */
export function writeFilterParams(
  params: URLSearchParams,
  filters: readonly { id: string; defaultValue?: unknown }[],
  values: FilterState,
): void {
  for (const { id, defaultValue } of filters) {
    params.delete(PREFIX + id);
    const value = own(values, id);
    const missing = defaultValue === undefined ? [] : said(defaultValue as FilterValue);
    if (JSON.stringify(said(value)) === JSON.stringify(missing)) continue;
    for (const text of encode(value ?? "")) params.append(PREFIX + id, text);
  }
}

const own = (filters: FilterState, id: string): FilterValue | undefined =>
  Object.hasOwn(filters, id) ? filters[id] : undefined;

/** What a value says: no value, "" and an empty selection or range all say nothing. */
const said = (value: FilterValue | undefined): string[] =>
  value === undefined ? [] : encode(value).filter((text) => text !== "");

function encode(value: FilterValue): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.length > 0 ? value : [""];
  return [value.from || value.to ? `${value.from ?? ""}..${value.to ?? ""}` : ""];
}
