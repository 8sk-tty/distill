// A block that waits for its rows (design v1/m8.md 3.1): a busy status named with the block's title,
// with a hidden "loading" text and a still skeleton as tall as what will be drawn.
import type { Messages } from "../internal/contracts.ts";
import { interpolate } from "../i18n/index.ts";
import { Skeleton } from "./skeleton.tsx";

export function LoadingStatus({
  title,
  messages,
  height,
}: {
  title: string | undefined;
  messages: Pick<Messages, "loading" | "loadingBlock">;
  height: number;
}) {
  const name = title?.trim() ? interpolate(messages.loadingBlock, { title }) : messages.loading;
  return (
    // `ds:relative`: the sr-only text is `position: absolute` and must not escape the pane's overflow clip.
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- tests and baselines select `role="status"`; `<output>` would change the element
    <div role="status" aria-busy="true" aria-label={name} className="ds:relative">
      <span className="ds:sr-only">{messages.loading}</span>
      <Skeleton height={height} />
    </div>
  );
}
