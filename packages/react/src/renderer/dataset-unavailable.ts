/**
 * Whether a block's dataset cannot be fetched at all (design v1/m5.md 3.6: `url_not_allowed`,
 * `url_handler_missing`). `CheckedFrame` shows the fallback this returns, like for a missing
 * resolver. Nothing is unavailable yet: the `url` dataset task fills this module.
 */
import type { ParsedDocument } from "@8sk-tty/distill-schema";
import { createContext } from "react";
import type { Messages } from "../i18n/messages-type.ts";
import type { RendererDiagnostic } from "../types.ts";

/** What the host allows for `url` datasets. */
export interface UrlAccess {
  hasHandler: boolean;
  allowedUrls: readonly string[];
}

export const UrlAccessContext = createContext<UrlAccess>({ hasHandler: false, allowedUrls: [] });

export interface DatasetUnavailable {
  kind: "missing-resolver" | "data-error";
  message: string;
  diagnostic: RendererDiagnostic;
}

export function datasetUnavailable(_input: {
  document: ParsedDocument;
  block: { id: string; type: string; dataset?: string };
  access: UrlAccess;
  messages: Messages;
}): DatasetUnavailable | undefined {
  return undefined;
}
