import type { ReviewStatus } from "@8sk-tty/distill-schema";
import type { Messages } from "../i18n/messages-type.ts";
import { Badge } from "./badge.tsx";

/**
 * The review state of a block as text ("AI", "Reviewed", "Edited"): the meaning is in the words,
 * never in the colour alone. Shown only when the host turns `reviewBadge` on (default off); the
 * caller decides that, this part just draws the badge. `messages` is the merged message set of
 * the renderer (`ctx.messages` / `BlockEnvironment.messages`).
 */
export function ReviewBadge({
  status,
  messages,
}: {
  status: ReviewStatus;
  messages: Pick<Messages, "reviewAi" | "reviewReviewed" | "reviewEdited">;
}) {
  const text =
    status === "reviewed"
      ? messages.reviewReviewed
      : status === "edited"
        ? messages.reviewEdited
        : messages.reviewAi;
  return (
    <span data-review-status={status}>
      <Badge tone={status === "reviewed" ? "positive" : "neutral"}>{text}</Badge>
    </span>
  );
}
