/** Class names shared by the filter controls. Full literals, so Tailwind finds them. */

/** A `fieldset` (the element with the `group` role) without its browser styles. */
export const BARE_FIELDSET = "ds:m-0 ds:min-w-0 ds:border-0 ds:p-0";

export const FOCUS_RING =
  "ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)";

/** A label above its control. */
export const COLUMN = "ds:flex ds:min-w-0 ds:flex-col ds:gap-1";

export const LABEL = "ds:text-sm ds:font-medium ds:text-(color:--ds-muted-fg)";

/** Inputs and buttons: a 44px target in the look of `ui/Select`. */
export const FIELD = `ds:m-0 ds:min-h-[44px] ds:min-w-[44px] ds:max-w-full ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-muted-fg) ds:bg-(--ds-card) ds:px-3 ds:py-0 ds:text-sm ds:text-(color:--ds-card-fg) ds:[font:inherit] ${FOCUS_RING}`;

export const BUTTON = `${FIELD} ds:inline-flex ds:cursor-pointer ds:items-center ds:justify-between ds:gap-2`;
