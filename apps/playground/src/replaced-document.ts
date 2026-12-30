// A browser spec can put its own document in the place of one a page is built with: e2e/fixtures/replace-document.ts
// sets `__e2eDocuments` before the page's scripts run. Nothing else sets it, so everywhere else this returns `doc`.
// The documents are JSON texts, parsed here: a hostile key such as `__proto__` then stays an own key.

/** The document a spec set under `name`, or `doc`. */
export function replacedDocument<T>(name: string, doc: T): T {
  const documents = (globalThis as { __e2eDocuments?: Record<string, string> }).__e2eDocuments;
  return documents && Object.hasOwn(documents, name) ? (JSON.parse(documents[name]!) as T) : doc;
}

/** `replacedDocument` for every document of a list, by its name. */
export function replacedDocuments(documents: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(documents).map(([name, doc]) => [name, replacedDocument(name, doc)]),
  );
}
