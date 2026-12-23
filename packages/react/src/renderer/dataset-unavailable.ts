/**
 * Whether a block's dataset cannot be fetched at all (design v1/m5.md 3.6: `url_not_allowed`,
 * `url_handler_missing`). `CheckedFrame` shows the fallback this returns, like for a missing
 * resolver. The URL itself is never put in a message.
 */
import type { ParsedDocument } from "@8sk-tty/distill-schema";
import { createContext } from "react";
import { matchUrl, warnInvalidPrefixes } from "../data/url-allowlist.ts";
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

export function datasetUnavailable({
  document,
  block,
  access,
  messages,
}: {
  document: ParsedDocument;
  block: { id: string; type: string; dataset?: string };
  access: UrlAccess;
  messages: Messages;
}): DatasetUnavailable | undefined {
  const key = block.dataset;
  if (key === undefined || !Object.hasOwn(document.datasets, key)) return undefined;
  const entry = document.datasets[key];
  if (entry?.status !== "ok" || entry.dataset.type !== "url") return undefined;
  warnInvalidPrefixes(access.allowedUrls);
  const allowed = matchUrl(entry.dataset.url, access.allowedUrls).allowed;
  if (allowed && access.hasHandler) return undefined;
  const shared = {
    category: "semantic" as const,
    path: ["datasets", key, "url"],
    blockId: block.id,
  };
  return allowed
    ? {
        kind: "missing-resolver",
        message: messages.missingResolver,
        diagnostic: {
          ...shared,
          code: "url_handler_missing",
          severity: "warning",
          message: `Dataset "${key}" has type "url", but no urlHandler was given.`,
        },
      }
    : {
        kind: "data-error",
        message: messages.error,
        diagnostic: {
          ...shared,
          code: "url_not_allowed",
          severity: "warning",
          message: `Dataset "${key}": its URL is not allowed by allowedUrls, so it was not requested.`,
        },
      };
}
