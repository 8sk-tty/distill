// Catches a file the page downloads (CSV export).
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";

export interface Downloaded {
  /** The name the page suggested (the `download` attribute). */
  filename: string;
  /** The file as it is on disk: a BOM and CRLF are kept. */
  bytes: Buffer;
}

/** Runs `trigger` (for example a click) and returns the file it makes the page download. */
export async function download(page: Page, trigger: () => Promise<unknown>): Promise<Downloaded> {
  const [file] = await Promise.all([page.waitForEvent("download"), trigger()]);
  return { filename: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}
