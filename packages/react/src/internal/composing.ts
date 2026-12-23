import type { KeyboardEvent } from "react";

/**
 * An IME composition is in progress: Esc and Enter then belong to the input method, not to the field.
 * Safari sends the Enter that confirms a conversion after `compositionend`, marked by 229 alone.
 */
export const composing = (event: KeyboardEvent): boolean =>
  event.nativeEvent.isComposing || event.keyCode === 229;
