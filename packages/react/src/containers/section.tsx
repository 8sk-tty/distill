/**
 * The section container (ADR 0002 D-1, D-4): a heading (the block title, with its number) over its
 * children in the same 12-column grid / report flow as `grid`. A section with nothing to show renders
 * nothing, heading included; that includes `childNodes` filtered down to nothing, which does not
 * change any number (numbers come from the whole tree).
 *
 * Collapsible (`props.collapsible`, m3.md 3.12, ADR 0004 R4): on screen the heading holds a button
 * (`aria-expanded`, `aria-controls`, at least 44px tall; its marker points down when open and along the
 * reading direction when closed, mirrored under `dir` rtl) and the children sit in a `role="region"` wrapper.
 * A closed section keeps its heading and its number, and the wrapper stays (so `aria-controls` stays
 * valid) but is `hidden` and mounts nothing: its blocks are not drawn and not counted for ready. Open
 * or closed is `isSectionOpen` (`section-open.ts`: state, then `defaultOpen`, then the accordion group,
 * which counts only the members that render at this mode / tier / switch selection).
 * In print (all three paths have `target === "print"`) every section is open and the heading is plain
 * text with no button; the wrapper keeps its shape so the tree does not remount between screen and print.
 * A collapsible section with no title has nothing to click, so it is always open. Slides have
 * nothing to open either: every section there is open, with a plain heading. The heading stays a
 * direct child of the `<section>` (print CSS selects `[data-ds-section-level] > h2..h6`).
 */
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { useContext, useId, useMemo, type ReactNode } from "react";
import { ATTR, type ContainerComponentProps } from "../internal/contracts.ts";
import { SectionReactContext } from "../internal/section-context.ts";
import { useRenderContext } from "../renderer/context.ts";
import { Grid } from "./grid.tsx";
import { isSectionOpen } from "./section-open.ts";
import { sectionHeadingLevel, type HeadingLevel } from "./section-heading.ts";
import { sectionNumbers } from "./section-numbering.ts";
import { rendersNothing } from "./switch-logic.ts";

const HEADING_SIZE: Record<HeadingLevel, string> = {
  2: "ds:text-(length:--ds-h2-size)",
  3: "ds:text-(length:--ds-h3-size)",
  4: "ds:text-(length:--ds-h4-size)",
  5: "ds:text-(length:--ds-h4-size)",
  6: "ds:text-sm",
};

const BUTTON_STYLE = {
  display: "inline-flex",
  alignItems: "center",
  gap: "0.5em",
  minHeight: "44px",
  minWidth: "44px",
  margin: 0,
  padding: 0,
  border: 0,
  background: "none",
  color: "inherit",
  font: "inherit",
  textAlign: "start",
  cursor: "pointer",
} as const;

/**
 * The toggle's marker: open points down; closed points along the reading direction (toward the end of the
 * line): right under ltr, left under rtl (a fixed right-pointing triangle would point backwards there).
 */
function toggleGlyph(open: boolean, dir: "ltr" | "rtl"): string {
  if (open) return "▾";
  return dir === "rtl" ? "◂" : "▸";
}

export function Section(
  props: ContainerComponentProps<
    | { numbered?: boolean; collapsible?: boolean; defaultOpen?: boolean; accordionGroup?: string }
    | undefined
  > & { node: OkBlockNode },
) {
  const { node, block, childNodes } = props;
  const ctx = useRenderContext();
  const outer = useContext(SectionReactContext);
  const headingId = useId();
  const regionId = useId();
  const number = sectionNumbers(ctx.document.root, ctx.mode, ctx.tier, ctx.state.filters).get(
    node.path,
  );
  const title = block.title?.trim() ? block.title : undefined;
  const depth = outer.depth + (title === undefined ? 0 : 1);
  const numberPath = number ?? outer.numberPath;
  const inner = useMemo(() => ({ numberPath, depth }), [numberPath, depth]);
  const isFlow = ctx.mode === "report" || ctx.tier === "print";
  const empty = rendersNothing(
    { ...node, children: [...childNodes] },
    ctx.mode,
    isFlow,
    ctx.tier,
    ctx.state.filters,
  );
  if (empty) return null;

  const level = sectionHeadingLevel(outer.depth);
  const Heading = `h${level}` as const;
  // A slide is fixed material: nothing on it opens or closes.
  const collapsible =
    block.props?.collapsible === true && title !== undefined && ctx.mode !== "slides";
  const printing = ctx.target === "print";
  const open =
    !collapsible ||
    printing ||
    isSectionOpen(ctx.document.root, ctx.state, block.id, {
      mode: ctx.mode,
      tier: ctx.tier,
      values: ctx.state.filters,
    });
  const label = number ? `${number.join(".")} ${title}` : title;
  const body: ReactNode = (
    <SectionReactContext.Provider value={inner}>
      <Grid {...props} block={{ ...block, props: undefined }} />
    </SectionReactContext.Provider>
  );
  return (
    <section
      aria-labelledby={title === undefined ? undefined : headingId}
      {...{ [ATTR.sectionLevel]: depth }}
      style={{ display: "flex", flexDirection: "column", gap: "var(--ds-grid-gap)", minWidth: 0 }}
    >
      {title !== undefined && (
        <Heading
          id={headingId}
          className={`ds:m-0 ds:leading-[var(--ds-heading-line-height,1.375)] ds:font-semibold ${HEADING_SIZE[level]}`}
        >
          {collapsible && !printing ? (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={regionId}
              onClick={() => ctx.setOpenSection(block.id, !open)}
              className="ds:focus-visible:outline-2 ds:focus-visible:-outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)"
              style={BUTTON_STYLE}
            >
              <span aria-hidden="true">{toggleGlyph(open, ctx.dir)}</span>
              <span>{label}</span>
            </button>
          ) : (
            label
          )}
        </Heading>
      )}
      {collapsible ? (
        <div
          id={regionId}
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a second `<section>` per collapsible section would also be picked up as a block card by code that selects `section` (cards, print CSS); the region is a plain wrapper
          role="region"
          aria-labelledby={headingId}
          hidden={!open}
          style={{ minWidth: 0 }}
        >
          {open ? body : null}
        </div>
      ) : (
        body
      )}
    </section>
  );
}
