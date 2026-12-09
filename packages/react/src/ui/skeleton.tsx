import type { SkeletonProps } from "../internal/contracts.ts";

// `motion-safe:` = only when the user has not asked for reduced motion.
const BAR = "ds:rounded-(--ds-radius) ds:bg-(--ds-muted) ds:motion-safe:animate-pulse";

export function Skeleton({ height, lines }: SkeletonProps) {
  if (lines !== undefined && lines > 0) {
    const count = Math.floor(lines);
    return (
      <div
        aria-hidden="true"
        data-skeleton-lines={count}
        className="ds:flex ds:flex-col ds:gap-2"
        style={height !== undefined ? { height } : undefined}
      >
        {Array.from({ length: count }, (_, i) => (
          <div
            key={i}
            className={`${BAR} ds:h-4 ${i === count - 1 && count > 1 ? "ds:w-3/5" : "ds:w-full"}`}
          />
        ))}
      </div>
    );
  }
  return <div aria-hidden="true" className={`${BAR} ds:w-full`} style={{ height: height ?? 80 }} />;
}
