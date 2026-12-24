// The `limits` prop (m9.md 3.1): a value that cannot be used falls back to the default, and says so
// in development.
import { DEFAULT_LIMITS, type DistillLimits } from "@8sk-tty/distill-schema";
import { invalidLimits } from "@8sk-tty/distill-schema/internal";

const warned = new Set<string>();

/** One development warning per ignored limit and value (the guard is explained at `warnInvalidImageOrigins`). */
export function warnInvalidLimits(limits: Partial<DistillLimits> | undefined): void {
  try {
    if (process.env.NODE_ENV === "production") return;
  } catch {
    // `process` does not exist and nothing replaced the expression: treat it as development.
  }
  for (const name of invalidLimits(limits)) {
    const entry = `${name}: ${String(limits?.[name])}`;
    if (warned.has(entry)) continue;
    warned.add(entry);
    console.warn(
      `[distill] limits: ignored ${entry}. A limit is a positive integer, and maxDepth, maxRepeatInstances and maxClaimsPerInsight cannot be raised. The default ${DEFAULT_LIMITS[name]} is used.`,
    );
  }
}
