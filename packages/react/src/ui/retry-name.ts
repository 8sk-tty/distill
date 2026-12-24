// The accessible name of a block's retry button (design v1/m8.md 3.1): it says which block is retried.
import { interpolate } from "../i18n/index.ts";
import type { Messages } from "../internal/contracts.ts";

/**
 * Undefined without a title, or when a host's messages give a name without the visible "retry" text
 * (WCAG 2.5.3): the button's own text is then the name.
 */
export function retryName(
  title: string | undefined,
  messages: Pick<Messages, "retry" | "retryBlock">,
): string | undefined {
  if (!title?.trim()) return undefined;
  const name = interpolate(messages.retryBlock, { title });
  return name.toLowerCase().includes(messages.retry.toLowerCase()) ? name : undefined;
}
