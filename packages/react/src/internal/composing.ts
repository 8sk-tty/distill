import type { KeyboardEvent } from "react";

/**
 * An IME composition is in progress: Esc and Enter then belong to the input method, not to the field.
 * Safari sends the Enter that confirms a conversion after `compositionend`, marked by 229 alone.
 */
export const composingKey = (
  event: Pick<globalThis.KeyboardEvent, "isComposing" | "keyCode">,
): boolean => event.isComposing || event.keyCode === 229;

/** `composingKey` for the event of a React handler. */
export const composing = (event: KeyboardEvent): boolean => composingKey(event.nativeEvent);
