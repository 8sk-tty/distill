import type { BlockComponentProps } from "../../types.ts";
import { presentText } from "../present-text.ts";

interface DividerProps {
  label?: string;
}

/** The line itself: a border, so it also prints when the browser drops backgrounds. */
const RULE = "ds:border-0 ds:border-t ds:border-solid ds:border-(color:--ds-border)";

/**
 * A horizontal rule (m3.md §3.7). Without a label it is an `<hr>`. With one it is a separator named
 * by its label (`role="separator"` + `aria-label`), with the text centred on the line. `props` is
 * optional in the schema, so a divider may arrive without it. Nothing here forces a page break: on
 * paper it is just a line. The label is written by an AI (`dir="auto"`).
 */
export function Divider({ block }: BlockComponentProps<DividerProps | undefined>) {
  const label = presentText(block.props?.label);
  if (label === undefined) return <hr className={`ds:m-0 ds:w-full ${RULE}`} />;
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an `<hr>` cannot hold the label; the labelled separator needs a container
    <div role="separator" aria-label={label} className="ds:flex ds:items-center ds:gap-3">
      <span aria-hidden="true" className={`ds:flex-1 ${RULE}`} />
      <span
        dir="auto"
        className="ds:max-w-[80%] ds:text-sm ds:text-(color:--ds-muted-fg) ds:wrap-anywhere"
      >
        {label}
      </span>
      <span aria-hidden="true" className={`ds:flex-1 ${RULE}`} />
    </div>
  );
}
