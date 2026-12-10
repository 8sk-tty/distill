/** The name a reader sees for a filter, on screen and in print. A blank label counts as missing. */
export function filterLabel(filter: { id: string; label?: string | undefined }): string {
  return filter.label?.trim() ? filter.label : filter.id;
}
