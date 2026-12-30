// Puts a spec's document in the place of one a playground page is built with (apps/playground/src/replaced-document.ts).
// Call it before `page.goto`. A page that does not hold `name` keeps its own documents, so assert on what the new one shows.
import type { Page } from "@playwright/test";

/** `name`: a sample ("clean/m4-toc") or "button-print", the document of e2e-print.html. */
export async function replaceDocument(page: Page, name: string, doc: unknown): Promise<void> {
  await page.addInitScript(
    ([key, json]) => {
      const w = window as unknown as { __e2eDocuments?: Record<string, string> };
      (w.__e2eDocuments ??= {})[key!] = json!;
    },
    [name, JSON.stringify(doc)],
  );
}
