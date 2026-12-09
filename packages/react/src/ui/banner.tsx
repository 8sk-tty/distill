import type { ReactElement } from "react";
import type { BannerProps } from "../internal/contracts.ts";
import { IconInfo, IconWarning } from "./icons.tsx";

// info → status (polite). warning → alert: it says the document may not render as intended,
// so it is announced without waiting for the user to reach it.
const TONES: Record<
  BannerProps["tone"],
  { role: "status" | "alert"; icon: () => ReactElement; box: string }
> = {
  info: { role: "status", icon: IconInfo, box: "ds:border-(color:--ds-info)" },
  warning: { role: "alert", icon: IconWarning, box: "ds:border-(color:--ds-warning)" },
};

export function Banner({ tone, children }: BannerProps) {
  const { role, icon: Icon, box } = TONES[tone];
  return (
    <div
      role={role}
      data-tone={tone}
      className={`ds:flex ds:items-start ds:gap-3 ds:rounded-(--ds-radius) ds:border ds:border-l-4 ds:border-solid ds:bg-(--ds-muted) ds:px-4 ds:py-3 ds:text-sm ds:text-(color:--ds-fg) ${box}`}
    >
      <Icon />
      <div className="ds:min-w-0 ds:flex-1">{children}</div>
    </div>
  );
}
