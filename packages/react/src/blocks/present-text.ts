/** A title / description that is only whitespace counts as absent (the Card's rule for the title). */
export function presentText(text: string | undefined): string | undefined {
  return text !== undefined && text.trim() !== "" ? text : undefined;
}
