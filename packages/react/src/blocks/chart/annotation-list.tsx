// The annotations of a chart as a numbered list below the figure (m3.md 3.10). On a narrow screen the marks in the
// figure carry only a number and this list carries the text. Everywhere else the figure draws the text itself, but as
// SVG text inside `role="img"`, which a screen reader never reads: there the same list is still rendered, visually
// hidden (`visuallyHidden`), so the text stays in the accessibility tree. Outside the figure box, so it follows the
// root direction like the legend.
import type { Messages } from "../../i18n/messages-type.ts";
import type { AnnotationPlan } from "./plan.ts";

export function AnnotationList(props: {
  annotations: readonly AnnotationPlan[];
  messages: Pick<Messages, "annotationsLabel">;
  /** The figure draws the text itself: keep the list for assistive technology only. */
  visuallyHidden?: boolean;
}) {
  if (props.annotations.length === 0) return null;
  return (
    <div
      data-distill-chart-annotations=""
      className={
        props.visuallyHidden
          ? "ds:sr-only"
          : "ds:flex ds:flex-col ds:gap-1 ds:text-sm ds:text-muted-fg"
      }
    >
      <p className="ds:m-0 ds:text-xs ds:font-medium">{props.messages.annotationsLabel}</p>
      {/* Numbered by the list itself: the entries are in the same order as the numbers in the figure (1..n). */}
      <ol className="ds:m-0 ds:list-decimal ds:ps-5">
        {props.annotations.map((a) => (
          <li key={a.index} value={a.n}>
            {a.text}
          </li>
        ))}
      </ol>
    </div>
  );
}
