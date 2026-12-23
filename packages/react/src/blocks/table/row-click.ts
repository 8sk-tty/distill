/** `onBlockClick` of the table's rows and cards (design v1/m5.md 3.4). */
import { frozenRow, useBlockClick } from "../../renderer/block-click.ts";
import type { Row } from "../../types.ts";
import { activation, type Activation } from "../../ui/activation.ts";

/**
 * `undefined` without a handler and in print. `index` counts data rows in the shown order, from 0:
 * headings and the open detail are not counted.
 */
export function useRowActivation(
  blockId: string | undefined,
): ((row: Readonly<Row>, index: number) => Activation) | undefined {
  const click = useBlockClick();
  if (!click) return undefined;
  return (row, index) =>
    activation((native) =>
      click({
        kind: "table_row",
        blockId: blockId ?? "",
        blockType: "table",
        row: frozenRow(row),
        index,
        native,
      }),
    );
}
