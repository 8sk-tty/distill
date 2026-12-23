// In slides mode an edit form can hold an unsaved draft, which a filter change could take away with its
// block. A select, a checkbox or a button is refused by the renderer and the draft takes the focus. The
// controls that are typed into ask here first: typing must not move the focus into the draft.
import { createContext } from "react";

/** The field that holds an unsaved draft; undefined when a filter change takes nothing away. */
export const DraftHoldContext = createContext<() => HTMLElement | undefined>(() => undefined);
