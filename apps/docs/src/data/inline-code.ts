// The table cells are not markdown: this reads the one mark the data uses, `code`.
export function inlineParts(text: string): { code: boolean; text: string }[] {
  // With a capturing group, the odd items are what stood between backticks.
  return text
    .split(/`([^`]+)`/)
    .map((part, i) => ({ code: i % 2 === 1, text: part }))
    .filter((part) => part.text !== "");
}
