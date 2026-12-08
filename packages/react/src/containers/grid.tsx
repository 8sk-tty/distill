import { PAIR_GAP_PX } from "../internal/geometry.ts";
import type { ContainerComponentProps } from "../internal/contracts.ts";
import { planGrid } from "../layout/plan.ts";
import { useRenderContext } from "../renderer/context.ts";
import { useBlockEnvironment } from "../renderer/environment.ts";

/**
 * Grid container (design ch.3). Screen: 12 columns, spans from `resolveSpan`. Report flow (print, and
 * report on screen): half-width blocks pair up two per row, a full block sits alone, an odd half stays
 * half width on the left. Everything that decides GEOMETRY is an inline style, so the layout does not
 * depend on which utilities the CSS build emits; `ds:` classes are for cosmetics only.
 * `minWidth: 0` on every cell keeps wide children (tables, charts) from pushing the page sideways.
 */
export function Grid({ childNodes, renderChild }: ContainerComponentProps<{ columns?: 12 } | undefined>) {
  const ctx = useRenderContext();
  const env = useBlockEnvironment();
  const plan = planGrid(childNodes, ctx.mode, ctx.tier, env.width);

  if (plan.kind === "grid") {
    return (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(12, minmax(0, 1fr))", gap: PAIR_GAP_PX, minWidth: 0 }}>
        {plan.cells.map(({ node, width }) => (
          <div key={node.path} style={{ gridColumn: `span ${width.span}`, minWidth: 0 }}>
            {renderChild(node, width)}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: PAIR_GAP_PX, minWidth: 0 }}>
      {plan.rows.map((row) => {
        const first = row[0];
        if (!first) return null;
        // A stacked grid (itself half width) fills its cell: its children are labelled half but are one per row.
        const alone = row.length === 1 && (plan.stacked || first.width.width === "full");
        return (
          <div
            key={first.node.path}
            style={alone ? { minWidth: 0 } : { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: PAIR_GAP_PX, minWidth: 0 }}
          >
            {row.map(({ node, width }) => (
              <div key={node.path} style={{ minWidth: 0 }}>
                {renderChild(node, width)}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
