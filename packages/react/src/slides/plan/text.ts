// Estimated height of wrapped plain text.

/** Lines of one piece of text; a surrogate pair and a full-width character count as one. */
function lineCount(text: string, width: number, fontPx: number): number {
  const perLine = Math.max(1, Math.floor(width / fontPx));
  return Math.max(1, Math.ceil([...text].length / perLine));
}

export const textHeight = (
  texts: readonly string[],
  width: number,
  fontPx: number,
  linePx: number,
): number => texts.reduce((sum, text) => sum + lineCount(text, width, fontPx) * linePx, 0);
