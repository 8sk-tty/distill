import { Callout } from "../blocks/callout/index.tsx";
import { ChartByMode } from "../blocks/chart/slide.tsx";
import { Divider } from "../blocks/divider/index.tsx";
import { Image } from "../blocks/image/index.tsx";
import { InsightByMode } from "../blocks/insight/slide.tsx";
import { KpiGrid } from "../blocks/kpi-grid/index.tsx";
import { Markdown } from "../blocks/markdown/index.tsx";
import { TableByMode } from "../blocks/table/slide.tsx";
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
      chart: { component: ChartByMode, async: true },
      table: { component: TableByMode, async: (_node, data) => tableSettlesItself(data) },
      insight: { component: InsightByMode, async: false },
      markdown: { component: Markdown, async: false },
      callout: { component: Callout, async: false },
      // image settles itself (at once on screen; on load / error / decode in print), like chart
      image: { component: Image, async: true },
      divider: { component: Divider, async: false },
    },
    containers: { grid: Grid, switch: Switch },
    custom: buildCustomMap(custom),
  };
}
