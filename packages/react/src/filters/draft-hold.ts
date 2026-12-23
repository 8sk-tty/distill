// In slides mode an edit form can hold an unsaved draft, which a filter change could take away with its
// block. A checkbox or a button, and a select picked with the pointer, is refused by the renderer and the
// draft takes the focus. The controls that are typed into (a select changed from the keyboard is one)
// ask here first: typing must not move the focus into the draft.
import { createContext } from "react";

/** The field that holds an unsaved draft; undefined when a filter change takes nothing away. */
export const DraftHoldContext = createContext<() => HTMLElement | undefined>(() => undefined);
