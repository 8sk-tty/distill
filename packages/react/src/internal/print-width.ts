// The width a block is laid out in on a printed page when a stack's columns narrow it: a block's own `width`
// says "half" for every column of a flow row, however many there are.
import { createContext } from "react";

/** px; undefined where no stack narrows the block (and always on screen and on slides). */
export const PrintColumnWidth = createContext<number | undefined>(undefined);
