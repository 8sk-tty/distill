// The accessible name of a block's retry button (design v1/m8.md 3.1): it says which block is retried.
import { interpolate } from "../i18n/index.ts";
import type { Messages } from "../internal/contracts.ts";

/** Undefined without a title: the button's own text ("retry") is the name. */
export function retryName(
  title: string | undefined,
  messages: Pick<Messages, "retryBlock">,
): string | undefined {
  return title?.trim() ? interpolate(messages.retryBlock, { title }) : undefined;
}
