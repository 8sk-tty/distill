/** Used when a document names no time zone, or one that this runtime does not know. */
export const DEFAULT_TIME_ZONE = "UTC";

/** The value when it is a time zone that this runtime's Intl knows, else undefined. */
export function validTimeZone(value: unknown): string | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  try {
    // oxlint-disable-next-line eslint/no-new -- the constructor throws a RangeError for an invalid value; constructing it is the check
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    return undefined;
  }
}
