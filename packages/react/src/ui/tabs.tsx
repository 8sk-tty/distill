import { type KeyboardEvent, useId } from "react";
import type { ChoiceProps } from "../internal/contracts.ts";
import { choiceListId, choicePanelId, escapeIdPart, nextChoiceIndex } from "./choice-keys.ts";

/**
 * `ChoiceProps` plus an optional `id`: the switch container passes the same id to `Tabs` and to
 * its `role="tabpanel"` element (`choicePanelId(id, selected)`), so `aria-controls` resolves.
 * Without `id`, `useId()` names the tab ids and `aria-controls` is omitted (no panel to point at). With `id`, only the selected tab has `aria-controls`.
 */
export type TabsProps = ChoiceProps & { id?: string | undefined };

const TAB_BASE =
  "ds:inline-flex ds:min-h-[44px] ds:min-w-[44px] ds:shrink-0 ds:cursor-pointer ds:items-center ds:justify-center ds:whitespace-nowrap ds:border-0 ds:border-b-2 ds:border-solid ds:bg-transparent ds:px-4 ds:text-sm ds:[font:inherit] ds:hover:bg-(--ds-muted) ds:focus-visible:outline-2 ds:focus-visible:-outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)";
// Selected state = underline + stronger text colour. Same font weight and an existing (transparent)
// border on every tab, so selecting a tab never changes any tab's size or position.
const TAB_SELECTED = "ds:border-(color:--ds-primary) ds:text-(color:--ds-fg)";
const TAB_IDLE = "ds:border-transparent ds:text-(color:--ds-muted-fg)";

export function Tabs({ label, items, value, onChange, id }: TabsProps) {
  const generated = useId();
  // `id` is the raw block id from the container; "" counts as absent. Escaping lives in the helpers.
  const given = id !== undefined && id !== "" ? id : undefined;
  const base = given ?? generated;
  const selectedIndex = items.findIndex((i) => i.id === value);
  // With no matching value the first tab stays reachable with Tab.
  const tabStopIndex = selectedIndex >= 0 ? selectedIndex : 0;
  // The tab ids are `choiceTabId`; `base` can be long, so it is escaped once for all the tabs.
  const tabIdPrefix = `${choiceListId(base)}_tab_`;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Leave browser / OS shortcuts alone (Alt+ArrowLeft = back, Cmd+ArrowLeft, Ctrl+Home ...).
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const target = (event.target as HTMLElement).closest<HTMLElement>('[role="tab"]');
    if (!target) return;
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
    // The arrow keys are visual: the list's own computed direction decides which one is "next".
    const dir = getComputedStyle(event.currentTarget).direction === "rtl" ? "rtl" : "ltr";
    const next = nextChoiceIndex(event.key, tabs.indexOf(target), items.length, dir);
    if (next === null) return;
    event.preventDefault();
    tabs[next]?.focus();
    const item = items[next];
    if (item !== undefined && item.id !== value) onChange(item.id); // automatic activation
  };

  return (
    // The keydown handler only routes keys of the focusable tabs inside; the list itself is not focusable.
    // oxlint-disable-next-line jsx-a11y/interactive-supports-focus -- the tablist container is deliberately not focusable (see the comment above); the tabs inside are
    <div
      id={choiceListId(base)}
      role="tablist"
      aria-label={label}
      aria-orientation="horizontal"
      onKeyDown={onKeyDown}
      className="ds:flex ds:max-w-full ds:overflow-x-auto ds:overflow-y-hidden ds:border-0 ds:border-b ds:border-solid ds:border-(color:--ds-border) ds:[scrollbar-width:thin]"
    >
      {items.map((item, index) => {
        const selected = index === selectedIndex;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={tabIdPrefix + escapeIdPart(item.id)}
            aria-selected={selected}
            // Only the selected tab, and only when the container passed `id`: the switch renders just the
            // selected panel, so other tabs would point at an element that does not exist.
            aria-controls={
              selected && given !== undefined ? choicePanelId(given, item.id) : undefined
            }
            tabIndex={index === tabStopIndex ? 0 : -1}
            // The label is the block's title (data): it takes its own direction, the list keeps the root's.
            dir="auto"
            onClick={() => {
              if (item.id !== value) onChange(item.id);
            }}
            className={`${TAB_BASE} ${selected ? TAB_SELECTED : TAB_IDLE}`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
