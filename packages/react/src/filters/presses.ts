/**
 * The pointers pressed while a popup list is open, kept one by one by `pointerId`: with two fingers
 * down, one on the list and one outside it, neither may decide for the other.
 */
export function createPressTracker() {
  /** The pointers that are down now: its type, and did it land outside? */
  const held = new Map<number, { outside: boolean; pointerType: string }>();
  /** Did the press that ended last land outside? A new press withdraws it. */
  let endedOutside = false;
  const holds = (outside: boolean) => [...held.values()].some((p) => p.outside === outside);

  return {
    down(pointerId: number, outside: boolean, isPrimary: boolean, pointerType: string) {
      // A primary pointer is the first one down of its type (touch, pen and mouse each have one),
      // so anything of that type still listed has lost its end.
      if (isPrimary) {
        for (const [id, press] of held) if (press.pointerType === pointerType) held.delete(id);
      }
      held.set(pointerId, { outside, pointerType });
      endedOutside = false;
    },
    /** `pointerup` or `pointercancel`. */
    end(pointerId: number) {
      const press = held.get(pointerId);
      if (press === undefined) return;
      held.delete(pointerId);
      endedOutside = press.outside;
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
