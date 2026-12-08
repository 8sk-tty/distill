import type { z } from "zod";
import { Chart } from "../blocks/chart/index.tsx";
import { Insight } from "../blocks/insight/index.tsx";
import { KpiGrid } from "../blocks/kpi-grid/index.tsx";
import { Markdown } from "../blocks/markdown/index.tsx";
import { Table } from "../blocks/table/index.tsx";
import { Grid } from "../containers/grid.tsx";
import { Switch } from "../containers/switch.tsx";
import type { BlockRegistry } from "../internal/contracts.ts";
import type { BlockComponentProps, BlockDefinition } from "../types.ts";

/**
 * Registers a custom block (design ch.4 "custom"). `props` is the Zod schema the document's
 * `props` must satisfy; `component` receives `BlockComponentProps` (design ch.13).
 */
export function defineBlock<S extends z.ZodType>(def: {
  name: string;
  props: S;
  component: React.ComponentType<BlockComponentProps<z.output<S>>>;
  async?: boolean;
}): BlockDefinition<S> {
  return { name: def.name, props: def.props, component: def.component, async: def.async ?? false };
}

export function createRegistry(custom: readonly BlockDefinition[] = []): BlockRegistry {
  const map = new Map<string, BlockDefinition>();
  for (const def of custom) {
    if (map.has(def.name)) throw new Error(`Distill: custom block "${def.name}" is registered twice`);
    map.set(def.name, def);
  }
  return {
    leaves: {
      kpi_grid: { component: KpiGrid, async: false },
      chart: { component: Chart, async: true },
      table: { component: Table, async: (_node, data) => data?.kind === "ref" || data?.kind === "print" },
      insight: { component: Insight, async: false },
      markdown: { component: Markdown, async: false },
    },
    containers: { grid: Grid, switch: Switch },
    custom: map,
  };
}
