/**
 * The section container (ADR 0002 D-1, D-4): a heading (the block title, with its number) over its
 * children in the same 12-column grid / report flow as `grid`. A section with nothing to show renders
 * nothing, heading included; that includes `childNodes` filtered down to nothing, which does not
 * change any number (numbers come from the whole tree).
 */
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { useContext, useId, useMemo } from "react";
import { ATTR, type ContainerComponentProps } from "../internal/contracts.ts";
import { PAIR_GAP_PX } from "../internal/geometry.ts";
import { SectionReactContext } from "../internal/section-context.ts";
import { useRenderContext } from "../renderer/context.ts";
import { Grid } from "./grid.tsx";
import { sectionHeadingLevel, type HeadingLevel } from "./section-heading.ts";
import { sectionNumbers } from "./section-numbering.ts";
import { rendersNothing } from "./switch-logic.ts";

const HEADING_SIZE: Record<HeadingLevel, string> = {
  2: "ds:text-xl",
  3: "ds:text-lg",
  4: "ds:text-base",
  5: "ds:text-base",
  6: "ds:text-sm",
};

export function Section(
  props: ContainerComponentProps<{ numbered?: boolean } | undefined> & { node: OkBlockNode },
) {
  const { node, block, childNodes } = props;
  const ctx = useRenderContext();
  const outer = useContext(SectionReactContext);
  const headingId = useId();
  const number = sectionNumbers(ctx.document.root, ctx.mode, ctx.tier).get(node.path);
  const title = block.title?.trim() ? block.title : undefined;
  const depth = outer.depth + (title === undefined ? 0 : 1);
  const numberPath = number ?? outer.numberPath;
  const inner = useMemo(() => ({ numberPath, depth }), [numberPath, depth]);
  const isFlow = ctx.mode === "report" || ctx.tier === "print";
  if (rendersNothing({ ...node, children: [...childNodes] }, ctx.mode, isFlow, ctx.tier))
    return null;

  const level = sectionHeadingLevel(outer.depth);
  const Heading = `h${level}` as const;
  return (
    <section
      aria-labelledby={title === undefined ? undefined : headingId}
      {...{ [ATTR.sectionLevel]: depth }}
      style={{ display: "flex", flexDirection: "column", gap: PAIR_GAP_PX, minWidth: 0 }}
    >
      {title !== undefined && (
        <Heading
          id={headingId}
          className={`ds:m-0 ds:leading-snug ds:font-semibold ${HEADING_SIZE[level]}`}
        >
          {number ? `${number.join(".")} ${title}` : title}
        </Heading>
      )}
      <SectionReactContext.Provider value={inner}>
        <Grid {...props} block={{ ...block, props: undefined }} />
      </SectionReactContext.Provider>
    </section>
  );
}
