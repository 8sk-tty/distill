// When the edit UI may be drawn (m3.md 3.17). The print tree has `editable: false` and the Ctrl+P snapshot
// renders it as `target: "print"`; the button print hides the screen tree by CSS (styles/print/edit.css).
export interface EditUiConditions {
  editable: boolean;
  hasHandler: boolean;
  mode: string;
  target: string;
  /** Internal; always false in M3 (M4 connects it). */
  presenting: boolean;
}

export function editUiVisible(c: EditUiConditions): boolean {
  return (
    c.editable &&
    c.hasHandler &&
    (c.mode === "report" || c.mode === "dashboard") &&
    c.target !== "print" &&
    !c.presenting
  );
}
