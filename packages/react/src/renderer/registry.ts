import { Chart } from "../blocks/chart/index.tsx";
import { Insight } from "../blocks/insight/index.tsx";
import { KpiGrid } from "../blocks/kpi-grid/index.tsx";
import { Markdown } from "../blocks/markdown/index.tsx";
import { Table } from "../blocks/table/index.tsx";
import { tableSettlesItself } from "../blocks/table/logic.ts";
import { Grid } from "../containers/grid.tsx";
import { Switch } from "../containers/switch.tsx";
import type { BlockRegistry } from "../internal/contracts.ts";
import type { BlockDefinition } from "../types.ts";
import { buildCustomMap } from "./registry-core.ts";

export { defineBlock } from "./registry-core.ts";

export function createRegistry(custom: readonly BlockDefinition[] = []): BlockRegistry {
  return {
    leaves: {
      kpi_grid: { component: KpiGrid, async: false },
      chart: { component: Chart, async: true },
      table: { component: Table, async: (_node, data) => tableSettlesItself(data) },
      insight: { component: Insight, async: false },
      markdown: { component: Markdown, async: false },
    },
    containers: { grid: Grid, switch: Switch },
    custom: buildCustomMap(custom),
  };
}
