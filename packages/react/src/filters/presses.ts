/**
 * The pointers pressed while a popup list is open, kept one by one by `pointerId`: with two fingers
 * down, one on the list and one outside it, neither may decide for the other.
 */
export function createPressTracker() {
  /** The pointers that are down now: did each one land outside? */
  const held = new Map<number, boolean>();
  /** Did the press that ended last land outside? A new press withdraws it. */
  let endedOutside = false;
  const holds = (outside: boolean) => [...held.values()].includes(outside);

  return {
    down(pointerId: number, outside: boolean, isPrimary: boolean) {
      // A primary pointer is the first one down, so anything still listed has lost its end.
      if (isPrimary) held.clear();
      held.set(pointerId, outside);
      endedOutside = false;
    },
    /** `pointerup` or `pointercancel`. */
    end(pointerId: number) {
      const outside = held.get(pointerId);
      if (outside === undefined) return;
      held.delete(pointerId);
      endedOutside = outside;
    },
    /** A press outside is over, and no other pointer is still on the control. */
    shouldClose: () => endedOutside && !holds(false),
    /** A press outside is under way or just over, so a focus move belongs to it. */
    pressingOutside: () => endedOutside || holds(true),
    /** Forgets every press: a native popup can swallow the end of one. */
    reset() {
      held.clear();
      endedOutside = false;
    },
  };
}
