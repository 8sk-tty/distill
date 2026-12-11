import { z } from "zod";
/** A custom block definition that the schema package can validate (React-free). */
interface SchemaBlockDefinition<P extends z.ZodType = z.ZodType> {
  readonly name: string;
  readonly props: P;
}
export declare function defineSchemaBlock<P extends z.ZodType>(def: {
  name: string;
  props: P;
}): SchemaBlockDefinition<P>;
export declare const BLOCK_TYPES: readonly ["grid", "switch", "kpi_grid", "chart", "table", "insight", "markdown", "custom"];
export declare const CONTAINER_TYPES: readonly ["grid", "switch"];
type BlockType = (typeof BLOCK_TYPES)[number];
/** Per-block schemas: containers' children are validated one by one afterwards. */
declare const nodeSchemas: {
  grid: z.ZodObject<{
    id: z.ZodString;
    title: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodString>;
    dataset: z.ZodOptional<z.ZodString>;
    layout: z.ZodOptional<z.ZodObject<{
      colSpan: z.ZodOptional<z.ZodInt>;
      narrow: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      medium: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      dashboard: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      report: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      slides: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        template: z.ZodOptional<z.ZodEnum<{
          cover: "cover";
          hero: "hero";
          "kpi-chart": "kpi-chart";
          "two-column": "two-column";
        }>>;
      }, z.core.$strict>>;
    }, z.core.$strict>>;
    visibility: z.ZodOptional<z.ZodArray<z.ZodEnum<{
      dashboard: "dashboard";
      report: "report";
      slides: "slides";
    }>>>;
    print: z.ZodOptional<z.ZodObject<{
      maxRows: z.ZodOptional<z.ZodInt>;
      breakBefore: z.ZodOptional<z.ZodBoolean>;
      keepTogether: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>>;
    type: z.ZodLiteral<"grid">;
    props: z.ZodOptional<z.ZodObject<{
      columns: z.ZodOptional<z.ZodLiteral<12>>;
    }, z.core.$strict>>;
    children: z.ZodArray<z.ZodUnknown>;
  }, z.core.$strip>;
  switch: z.ZodObject<{
    id: z.ZodString;
    title: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodString>;
    dataset: z.ZodOptional<z.ZodString>;
    layout: z.ZodOptional<z.ZodObject<{
      colSpan: z.ZodOptional<z.ZodInt>;
      narrow: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      medium: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      dashboard: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      report: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      slides: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        template: z.ZodOptional<z.ZodEnum<{
          cover: "cover";
          hero: "hero";
          "kpi-chart": "kpi-chart";
          "two-column": "two-column";
        }>>;
      }, z.core.$strict>>;
    }, z.core.$strict>>;
    visibility: z.ZodOptional<z.ZodArray<z.ZodEnum<{
      dashboard: "dashboard";
      report: "report";
      slides: "slides";
    }>>>;
    print: z.ZodOptional<z.ZodObject<{
      maxRows: z.ZodOptional<z.ZodInt>;
      breakBefore: z.ZodOptional<z.ZodBoolean>;
      keepTogether: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>>;
    type: z.ZodLiteral<"switch">;
    props: z.ZodObject<{
      control: z.ZodEnum<{
        segmented: "segmented";
        select: "select";
        tabs: "tabs";
      }>;
      label: z.ZodOptional<z.ZodString>;
      printAs: z.ZodOptional<z.ZodEnum<{
        all: "all";
        current: "current";
        hide: "hide";
      }>>;
      defaultValue: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>;
    children: z.ZodArray<z.ZodUnknown>;
  }, z.core.$strip>;
  kpi_grid: z.ZodObject<{
    id: z.ZodString;
    title: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodString>;
    dataset: z.ZodOptional<z.ZodString>;
    layout: z.ZodOptional<z.ZodObject<{
      colSpan: z.ZodOptional<z.ZodInt>;
      narrow: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      medium: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      dashboard: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      report: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      slides: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        template: z.ZodOptional<z.ZodEnum<{
          cover: "cover";
          hero: "hero";
          "kpi-chart": "kpi-chart";
          "two-column": "two-column";
        }>>;
      }, z.core.$strict>>;
    }, z.core.$strict>>;
    visibility: z.ZodOptional<z.ZodArray<z.ZodEnum<{
      dashboard: "dashboard";
      report: "report";
      slides: "slides";
    }>>>;
    print: z.ZodOptional<z.ZodObject<{
      maxRows: z.ZodOptional<z.ZodInt>;
      breakBefore: z.ZodOptional<z.ZodBoolean>;
      keepTogether: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>>;
    type: z.ZodLiteral<"kpi_grid">;
    props: z.ZodObject<{
      items: z.ZodArray<z.ZodObject<{
        label: z.ZodString;
        value: z.ZodNullable<z.ZodNumber>;
        format: z.ZodOptional<z.ZodObject<{
          style: z.ZodOptional<z.ZodEnum<{
            currency: "currency";
            decimal: "decimal";
            percent: "percent";
            unit: "unit";
          }>>;
          currency: z.ZodOptional<z.ZodString>;
          unit: z.ZodOptional<z.ZodString>;
          notation: z.ZodOptional<z.ZodEnum<{
            compact: "compact";
            standard: "standard";
          }>>;
          signDisplay: z.ZodOptional<z.ZodEnum<{
            always: "always";
            auto: "auto";
            exceptZero: "exceptZero";
            never: "never";
          }>>;
          minimumFractionDigits: z.ZodOptional<z.ZodInt>;
          maximumFractionDigits: z.ZodOptional<z.ZodInt>;
          useGrouping: z.ZodOptional<z.ZodBoolean>;
          dateStyle: z.ZodOptional<z.ZodEnum<{
            full: "full";
            long: "long";
            medium: "medium";
            short: "short";
          }>>;
          timeStyle: z.ZodOptional<z.ZodEnum<{
            full: "full";
            long: "long";
            medium: "medium";
            short: "short";
          }>>;
        }, z.core.$strict>>;
        sentiment: z.ZodOptional<z.ZodEnum<{
          negative: "negative";
          neutral: "neutral";
          positive: "positive";
        }>>;
        comparisons: z.ZodOptional<z.ZodArray<z.ZodObject<{
          label: z.ZodOptional<z.ZodString>;
          value: z.ZodNumber;
          kind: z.ZodEnum<{
            absolute: "absolute";
            relative: "relative";
          }>;
          format: z.ZodOptional<z.ZodObject<{
            style: z.ZodOptional<z.ZodEnum<{
              currency: "currency";
              decimal: "decimal";
              percent: "percent";
              unit: "unit";
            }>>;
            currency: z.ZodOptional<z.ZodString>;
            unit: z.ZodOptional<z.ZodString>;
            notation: z.ZodOptional<z.ZodEnum<{
              compact: "compact";
              standard: "standard";
            }>>;
            signDisplay: z.ZodOptional<z.ZodEnum<{
              always: "always";
              auto: "auto";
              exceptZero: "exceptZero";
              never: "never";
            }>>;
            minimumFractionDigits: z.ZodOptional<z.ZodInt>;
            maximumFractionDigits: z.ZodOptional<z.ZodInt>;
            useGrouping: z.ZodOptional<z.ZodBoolean>;
            dateStyle: z.ZodOptional<z.ZodEnum<{
              full: "full";
              long: "long";
              medium: "medium";
              short: "short";
            }>>;
            timeStyle: z.ZodOptional<z.ZodEnum<{
              full: "full";
              long: "long";
              medium: "medium";
              short: "short";
            }>>;
          }, z.core.$strict>>;
          sentiment: z.ZodOptional<z.ZodEnum<{
            negative: "negative";
            neutral: "neutral";
            positive: "positive";
          }>>;
        }, z.core.$strict>>>;
      }, z.core.$strict>>;
    }, z.core.$strict>;
  }, z.core.$strip>;
  chart: z.ZodObject<{
    id: z.ZodString;
    title: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodString>;
    layout: z.ZodOptional<z.ZodObject<{
      colSpan: z.ZodOptional<z.ZodInt>;
      narrow: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      medium: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      dashboard: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      report: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      slides: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        template: z.ZodOptional<z.ZodEnum<{
          cover: "cover";
          hero: "hero";
          "kpi-chart": "kpi-chart";
          "two-column": "two-column";
        }>>;
      }, z.core.$strict>>;
    }, z.core.$strict>>;
    visibility: z.ZodOptional<z.ZodArray<z.ZodEnum<{
      dashboard: "dashboard";
      report: "report";
      slides: "slides";
    }>>>;
    print: z.ZodOptional<z.ZodObject<{
      maxRows: z.ZodOptional<z.ZodInt>;
      breakBefore: z.ZodOptional<z.ZodBoolean>;
      keepTogether: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>>;
    type: z.ZodLiteral<"chart">;
    dataset: z.ZodString;
    props: z.ZodObject<{
      chartType: z.ZodEnum<{
        area: "area";
        bar: "bar";
        donut: "donut";
        funnel: "funnel";
        heatmap: "heatmap";
        line: "line";
        pie: "pie";
        scatter: "scatter";
        waterfall: "waterfall";
      }>;
      x: z.ZodString;
      series: z.ZodArray<z.ZodObject<{
        field: z.ZodString;
        label: z.ZodOptional<z.ZodString>;
        format: z.ZodOptional<z.ZodObject<{
          style: z.ZodOptional<z.ZodEnum<{
            currency: "currency";
            decimal: "decimal";
            percent: "percent";
            unit: "unit";
          }>>;
          currency: z.ZodOptional<z.ZodString>;
          unit: z.ZodOptional<z.ZodString>;
          notation: z.ZodOptional<z.ZodEnum<{
            compact: "compact";
            standard: "standard";
          }>>;
          signDisplay: z.ZodOptional<z.ZodEnum<{
            always: "always";
            auto: "auto";
            exceptZero: "exceptZero";
            never: "never";
          }>>;
          minimumFractionDigits: z.ZodOptional<z.ZodInt>;
          maximumFractionDigits: z.ZodOptional<z.ZodInt>;
          useGrouping: z.ZodOptional<z.ZodBoolean>;
          dateStyle: z.ZodOptional<z.ZodEnum<{
            full: "full";
            long: "long";
            medium: "medium";
            short: "short";
          }>>;
          timeStyle: z.ZodOptional<z.ZodEnum<{
            full: "full";
            long: "long";
            medium: "medium";
            short: "short";
          }>>;
        }, z.core.$strict>>;
      }, z.core.$strict>>;
      stacked: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>;
  }, z.core.$strip>;
  table: z.ZodObject<{
    id: z.ZodString;
    title: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodString>;
    layout: z.ZodOptional<z.ZodObject<{
      colSpan: z.ZodOptional<z.ZodInt>;
      narrow: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      medium: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      dashboard: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      report: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      slides: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        template: z.ZodOptional<z.ZodEnum<{
          cover: "cover";
          hero: "hero";
          "kpi-chart": "kpi-chart";
          "two-column": "two-column";
        }>>;
      }, z.core.$strict>>;
    }, z.core.$strict>>;
    visibility: z.ZodOptional<z.ZodArray<z.ZodEnum<{
      dashboard: "dashboard";
      report: "report";
      slides: "slides";
    }>>>;
    print: z.ZodOptional<z.ZodObject<{
      maxRows: z.ZodOptional<z.ZodInt>;
      breakBefore: z.ZodOptional<z.ZodBoolean>;
      keepTogether: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>>;
    type: z.ZodLiteral<"table">;
    dataset: z.ZodString;
    props: z.ZodOptional<z.ZodObject<{
      columns: z.ZodOptional<z.ZodArray<z.ZodString>>;
      defaultSort: z.ZodOptional<z.ZodArray<z.ZodObject<{
        field: z.ZodString;
        dir: z.ZodEnum<{
          asc: "asc";
          desc: "desc";
        }>;
      }, z.core.$strict>>>;
    }, z.core.$strict>>;
  }, z.core.$strip>;
  insight: z.ZodObject<{
    id: z.ZodString;
    title: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodString>;
    dataset: z.ZodOptional<z.ZodString>;
    layout: z.ZodOptional<z.ZodObject<{
      colSpan: z.ZodOptional<z.ZodInt>;
      narrow: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      medium: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      dashboard: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      report: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      slides: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        template: z.ZodOptional<z.ZodEnum<{
          cover: "cover";
          hero: "hero";
          "kpi-chart": "kpi-chart";
          "two-column": "two-column";
        }>>;
      }, z.core.$strict>>;
    }, z.core.$strict>>;
    visibility: z.ZodOptional<z.ZodArray<z.ZodEnum<{
      dashboard: "dashboard";
      report: "report";
      slides: "slides";
    }>>>;
    print: z.ZodOptional<z.ZodObject<{
      maxRows: z.ZodOptional<z.ZodInt>;
      breakBefore: z.ZodOptional<z.ZodBoolean>;
      keepTogether: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>>;
    type: z.ZodLiteral<"insight">;
    props: z.ZodObject<{
      summary: z.ZodString;
      highlights: z.ZodOptional<z.ZodNullable<z.ZodArray<z.ZodObject<{
        text: z.ZodString;
      }, z.core.$strict>>>>;
      concerns: z.ZodOptional<z.ZodNullable<z.ZodArray<z.ZodObject<{
        text: z.ZodString;
      }, z.core.$strict>>>>;
    }, z.core.$strict>;
  }, z.core.$strip>;
  markdown: z.ZodObject<{
    id: z.ZodString;
    title: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodString>;
    dataset: z.ZodOptional<z.ZodString>;
    layout: z.ZodOptional<z.ZodObject<{
      colSpan: z.ZodOptional<z.ZodInt>;
      narrow: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      medium: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      dashboard: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      report: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      slides: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        template: z.ZodOptional<z.ZodEnum<{
          cover: "cover";
          hero: "hero";
          "kpi-chart": "kpi-chart";
          "two-column": "two-column";
        }>>;
      }, z.core.$strict>>;
    }, z.core.$strict>>;
    visibility: z.ZodOptional<z.ZodArray<z.ZodEnum<{
      dashboard: "dashboard";
      report: "report";
      slides: "slides";
    }>>>;
    print: z.ZodOptional<z.ZodObject<{
      maxRows: z.ZodOptional<z.ZodInt>;
      breakBefore: z.ZodOptional<z.ZodBoolean>;
      keepTogether: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>>;
    type: z.ZodLiteral<"markdown">;
    props: z.ZodObject<{
      content: z.ZodString;
    }, z.core.$strict>;
  }, z.core.$strip>;
  custom: z.ZodObject<{
    id: z.ZodString;
    title: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodString>;
    dataset: z.ZodOptional<z.ZodString>;
    layout: z.ZodOptional<z.ZodObject<{
      colSpan: z.ZodOptional<z.ZodInt>;
      narrow: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      medium: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        hidden: z.ZodOptional<z.ZodBoolean>;
      }, z.core.$strict>>;
      dashboard: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      report: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
      }, z.core.$strict>>;
      slides: z.ZodOptional<z.ZodObject<{
        colSpan: z.ZodOptional<z.ZodInt>;
        order: z.ZodOptional<z.ZodInt>;
        template: z.ZodOptional<z.ZodEnum<{
          cover: "cover";
          hero: "hero";
          "kpi-chart": "kpi-chart";
          "two-column": "two-column";
        }>>;
      }, z.core.$strict>>;
    }, z.core.$strict>>;
    visibility: z.ZodOptional<z.ZodArray<z.ZodEnum<{
      dashboard: "dashboard";
      report: "report";
      slides: "slides";
    }>>>;
    print: z.ZodOptional<z.ZodObject<{
      maxRows: z.ZodOptional<z.ZodInt>;
      breakBefore: z.ZodOptional<z.ZodBoolean>;
      keepTogether: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strict>>;
    type: z.ZodLiteral<"custom">;
    name: z.ZodString;
    props: z.ZodOptional<z.ZodUnknown>;
  }, z.core.$strip>;
};
type NodeOutput<K extends BlockType> = z.output<(typeof nodeSchemas)[K]>;
type WithoutChildren<T> = Omit<T, "children">;
type GridBlock = WithoutChildren<NodeOutput<"grid">>;
type SwitchBlock = WithoutChildren<NodeOutput<"switch">>;
type KpiGridBlock = NodeOutput<"kpi_grid">;
type ChartBlock = NodeOutput<"chart">;
type TableBlock = NodeOutput<"table">;
type InsightBlock = NodeOutput<"insight">;
type MarkdownBlock = NodeOutput<"markdown">;
type CustomBlock = NodeOutput<"custom">;
/** A validated block without its children (see `BlockNode` for the tree). */
type Block = GridBlock | SwitchBlock | KpiGridBlock | ChartBlock | TableBlock | InsightBlock | MarkdownBlock | CustomBlock;
/** Authoring types: a document as written by a batch job. */
type ContainerBlockInput = (GridBlock | SwitchBlock) & {
  children: BlockInput[];
};
type BlockInput = ContainerBlockInput | KpiGridBlock | ChartBlock | TableBlock | InsightBlock | MarkdownBlock | CustomBlock;
declare const sentimentSchema: z.ZodEnum<{
  negative: "negative";
  neutral: "neutral";
  positive: "positive";
}>;
declare const comparisonSchema: z.ZodObject<{
  label: z.ZodOptional<z.ZodString>;
  value: z.ZodNumber;
  kind: z.ZodEnum<{
    absolute: "absolute";
    relative: "relative";
  }>;
  format: z.ZodOptional<z.ZodObject<{
    style: z.ZodOptional<z.ZodEnum<{
      currency: "currency";
      decimal: "decimal";
      percent: "percent";
      unit: "unit";
    }>>;
    currency: z.ZodOptional<z.ZodString>;
    unit: z.ZodOptional<z.ZodString>;
    notation: z.ZodOptional<z.ZodEnum<{
      compact: "compact";
      standard: "standard";
    }>>;
    signDisplay: z.ZodOptional<z.ZodEnum<{
      always: "always";
      auto: "auto";
      exceptZero: "exceptZero";
      never: "never";
    }>>;
    minimumFractionDigits: z.ZodOptional<z.ZodInt>;
    maximumFractionDigits: z.ZodOptional<z.ZodInt>;
    useGrouping: z.ZodOptional<z.ZodBoolean>;
    dateStyle: z.ZodOptional<z.ZodEnum<{
      full: "full";
      long: "long";
      medium: "medium";
      short: "short";
    }>>;
    timeStyle: z.ZodOptional<z.ZodEnum<{
      full: "full";
      long: "long";
      medium: "medium";
      short: "short";
    }>>;
  }, z.core.$strict>>;
  sentiment: z.ZodOptional<z.ZodEnum<{
    negative: "negative";
    neutral: "neutral";
    positive: "positive";
  }>>;
}, z.core.$strict>;
declare const kpiItemSchema: z.ZodObject<{
  label: z.ZodString;
  value: z.ZodNullable<z.ZodNumber>;
  format: z.ZodOptional<z.ZodObject<{
    style: z.ZodOptional<z.ZodEnum<{
      currency: "currency";
      decimal: "decimal";
      percent: "percent";
      unit: "unit";
    }>>;
    currency: z.ZodOptional<z.ZodString>;
    unit: z.ZodOptional<z.ZodString>;
    notation: z.ZodOptional<z.ZodEnum<{
      compact: "compact";
      standard: "standard";
    }>>;
    signDisplay: z.ZodOptional<z.ZodEnum<{
      always: "always";
      auto: "auto";
      exceptZero: "exceptZero";
      never: "never";
    }>>;
    minimumFractionDigits: z.ZodOptional<z.ZodInt>;
    maximumFractionDigits: z.ZodOptional<z.ZodInt>;
    useGrouping: z.ZodOptional<z.ZodBoolean>;
    dateStyle: z.ZodOptional<z.ZodEnum<{
      full: "full";
      long: "long";
      medium: "medium";
      short: "short";
    }>>;
    timeStyle: z.ZodOptional<z.ZodEnum<{
      full: "full";
      long: "long";
      medium: "medium";
      short: "short";
    }>>;
  }, z.core.$strict>>;
  sentiment: z.ZodOptional<z.ZodEnum<{
    negative: "negative";
    neutral: "neutral";
    positive: "positive";
  }>>;
  comparisons: z.ZodOptional<z.ZodArray<z.ZodObject<{
    label: z.ZodOptional<z.ZodString>;
    value: z.ZodNumber;
    kind: z.ZodEnum<{
      absolute: "absolute";
      relative: "relative";
    }>;
    format: z.ZodOptional<z.ZodObject<{
      style: z.ZodOptional<z.ZodEnum<{
        currency: "currency";
        decimal: "decimal";
        percent: "percent";
        unit: "unit";
      }>>;
      currency: z.ZodOptional<z.ZodString>;
      unit: z.ZodOptional<z.ZodString>;
      notation: z.ZodOptional<z.ZodEnum<{
        compact: "compact";
        standard: "standard";
      }>>;
      signDisplay: z.ZodOptional<z.ZodEnum<{
        always: "always";
        auto: "auto";
        exceptZero: "exceptZero";
        never: "never";
      }>>;
      minimumFractionDigits: z.ZodOptional<z.ZodInt>;
      maximumFractionDigits: z.ZodOptional<z.ZodInt>;
      useGrouping: z.ZodOptional<z.ZodBoolean>;
      dateStyle: z.ZodOptional<z.ZodEnum<{
        full: "full";
        long: "long";
        medium: "medium";
        short: "short";
      }>>;
      timeStyle: z.ZodOptional<z.ZodEnum<{
        full: "full";
        long: "long";
        medium: "medium";
        short: "short";
      }>>;
    }, z.core.$strict>>;
    sentiment: z.ZodOptional<z.ZodEnum<{
      negative: "negative";
      neutral: "neutral";
      positive: "positive";
    }>>;
  }, z.core.$strict>>>;
}, z.core.$strict>;
export declare const CHART_TYPES: readonly ["bar", "line", "area", "pie", "donut", "scatter", "heatmap", "funnel", "waterfall"];
/**
 * Generator-side insight schema for LLM strict structured output (ADR 0002, frozen in v0.1).
 * Every key is required, absence is `null`, and no additional properties are allowed.
 * Wrap the result as `{ id, type: "insight", props }`. Do not derive it from `insightPropsSchema`.
 */
export declare const insightSchema: z.ZodObject<{
  summary: z.ZodString;
  highlights: z.ZodNullable<z.ZodArray<z.ZodObject<{
    text: z.ZodString;
  }, z.core.$strict>>>;
  concerns: z.ZodNullable<z.ZodArray<z.ZodObject<{
    text: z.ZodString;
  }, z.core.$strict>>>;
}, z.core.$strict>;
type Sentiment = z.output<typeof sentimentSchema>;
type Comparison = z.output<typeof comparisonSchema>;
type KpiItem = z.output<typeof kpiItemSchema>;
type ChartType = (typeof CHART_TYPES)[number];
type InsightGeneration = z.output<typeof insightSchema>;
declare const columnTypeSchema: z.ZodEnum<{
  boolean: "boolean";
  date: "date";
  datetime: "datetime";
  number: "number";
  string: "string";
}>;
declare const columnSchema: z.ZodObject<{
  key: z.ZodString;
  label: z.ZodOptional<z.ZodString>;
  type: z.ZodEnum<{
    boolean: "boolean";
    date: "date";
    datetime: "datetime";
    number: "number";
    string: "string";
  }>;
  format: z.ZodOptional<z.ZodObject<{
    style: z.ZodOptional<z.ZodEnum<{
      currency: "currency";
      decimal: "decimal";
      percent: "percent";
      unit: "unit";
    }>>;
    currency: z.ZodOptional<z.ZodString>;
    unit: z.ZodOptional<z.ZodString>;
    notation: z.ZodOptional<z.ZodEnum<{
      compact: "compact";
      standard: "standard";
    }>>;
    signDisplay: z.ZodOptional<z.ZodEnum<{
      always: "always";
      auto: "auto";
      exceptZero: "exceptZero";
      never: "never";
    }>>;
    minimumFractionDigits: z.ZodOptional<z.ZodInt>;
    maximumFractionDigits: z.ZodOptional<z.ZodInt>;
    useGrouping: z.ZodOptional<z.ZodBoolean>;
    dateStyle: z.ZodOptional<z.ZodEnum<{
      full: "full";
      long: "long";
      medium: "medium";
      short: "short";
    }>>;
    timeStyle: z.ZodOptional<z.ZodEnum<{
      full: "full";
      long: "long";
      medium: "medium";
      short: "short";
    }>>;
  }, z.core.$strict>>;
  align: z.ZodOptional<z.ZodEnum<{
    center: "center";
    left: "left";
    right: "right";
  }>>;
  unit: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
declare const cellSchema: z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean, z.ZodNull]>;
declare const rowSchema: z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean, z.ZodNull]>>;
declare const inlineDatasetSchema: z.ZodObject<{
  type: z.ZodLiteral<"inline">;
  columns: z.ZodArray<z.ZodObject<{
    key: z.ZodString;
    label: z.ZodOptional<z.ZodString>;
    type: z.ZodEnum<{
      boolean: "boolean";
      date: "date";
      datetime: "datetime";
      number: "number";
      string: "string";
    }>;
    format: z.ZodOptional<z.ZodObject<{
      style: z.ZodOptional<z.ZodEnum<{
        currency: "currency";
        decimal: "decimal";
        percent: "percent";
        unit: "unit";
      }>>;
      currency: z.ZodOptional<z.ZodString>;
      unit: z.ZodOptional<z.ZodString>;
      notation: z.ZodOptional<z.ZodEnum<{
        compact: "compact";
        standard: "standard";
      }>>;
      signDisplay: z.ZodOptional<z.ZodEnum<{
        always: "always";
        auto: "auto";
        exceptZero: "exceptZero";
        never: "never";
      }>>;
      minimumFractionDigits: z.ZodOptional<z.ZodInt>;
      maximumFractionDigits: z.ZodOptional<z.ZodInt>;
      useGrouping: z.ZodOptional<z.ZodBoolean>;
      dateStyle: z.ZodOptional<z.ZodEnum<{
        full: "full";
        long: "long";
        medium: "medium";
        short: "short";
      }>>;
      timeStyle: z.ZodOptional<z.ZodEnum<{
        full: "full";
        long: "long";
        medium: "medium";
        short: "short";
      }>>;
    }, z.core.$strict>>;
    align: z.ZodOptional<z.ZodEnum<{
      center: "center";
      left: "left";
      right: "right";
    }>>;
    unit: z.ZodOptional<z.ZodString>;
  }, z.core.$strip>>;
  rows: z.ZodArray<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean, z.ZodNull]>>>;
}, z.core.$strip>;
declare const refDatasetSchema: z.ZodObject<{
  type: z.ZodLiteral<"ref">;
  sourceKey: z.ZodString;
  columns: z.ZodArray<z.ZodObject<{
    key: z.ZodString;
    label: z.ZodOptional<z.ZodString>;
    type: z.ZodEnum<{
      boolean: "boolean";
      date: "date";
      datetime: "datetime";
      number: "number";
      string: "string";
    }>;
    format: z.ZodOptional<z.ZodObject<{
      style: z.ZodOptional<z.ZodEnum<{
        currency: "currency";
        decimal: "decimal";
        percent: "percent";
        unit: "unit";
      }>>;
      currency: z.ZodOptional<z.ZodString>;
      unit: z.ZodOptional<z.ZodString>;
      notation: z.ZodOptional<z.ZodEnum<{
        compact: "compact";
        standard: "standard";
      }>>;
      signDisplay: z.ZodOptional<z.ZodEnum<{
        always: "always";
        auto: "auto";
        exceptZero: "exceptZero";
        never: "never";
      }>>;
      minimumFractionDigits: z.ZodOptional<z.ZodInt>;
      maximumFractionDigits: z.ZodOptional<z.ZodInt>;
      useGrouping: z.ZodOptional<z.ZodBoolean>;
      dateStyle: z.ZodOptional<z.ZodEnum<{
        full: "full";
        long: "long";
        medium: "medium";
        short: "short";
      }>>;
      timeStyle: z.ZodOptional<z.ZodEnum<{
        full: "full";
        long: "long";
        medium: "medium";
        short: "short";
      }>>;
    }, z.core.$strict>>;
    align: z.ZodOptional<z.ZodEnum<{
      center: "center";
      left: "left";
      right: "right";
    }>>;
    unit: z.ZodOptional<z.ZodString>;
  }, z.core.$strip>>;
}, z.core.$strip>;
/** Reserved for v0.3. The payload is opaque until then. */
declare const urlDatasetSchema: z.ZodObject<{
  type: z.ZodLiteral<"url">;
}, z.core.$loose>;
declare const datasetSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
  type: z.ZodLiteral<"inline">;
  columns: z.ZodArray<z.ZodObject<{
    key: z.ZodString;
    label: z.ZodOptional<z.ZodString>;
    type: z.ZodEnum<{
      boolean: "boolean";
      date: "date";
      datetime: "datetime";
      number: "number";
      string: "string";
    }>;
    format: z.ZodOptional<z.ZodObject<{
      style: z.ZodOptional<z.ZodEnum<{
        currency: "currency";
        decimal: "decimal";
        percent: "percent";
        unit: "unit";
      }>>;
      currency: z.ZodOptional<z.ZodString>;
      unit: z.ZodOptional<z.ZodString>;
      notation: z.ZodOptional<z.ZodEnum<{
        compact: "compact";
        standard: "standard";
      }>>;
      signDisplay: z.ZodOptional<z.ZodEnum<{
        always: "always";
        auto: "auto";
        exceptZero: "exceptZero";
        never: "never";
      }>>;
      minimumFractionDigits: z.ZodOptional<z.ZodInt>;
      maximumFractionDigits: z.ZodOptional<z.ZodInt>;
      useGrouping: z.ZodOptional<z.ZodBoolean>;
      dateStyle: z.ZodOptional<z.ZodEnum<{
        full: "full";
        long: "long";
        medium: "medium";
        short: "short";
      }>>;
      timeStyle: z.ZodOptional<z.ZodEnum<{
        full: "full";
        long: "long";
        medium: "medium";
        short: "short";
      }>>;
    }, z.core.$strict>>;
    align: z.ZodOptional<z.ZodEnum<{
      center: "center";
      left: "left";
      right: "right";
    }>>;
    unit: z.ZodOptional<z.ZodString>;
  }, z.core.$strip>>;
  rows: z.ZodArray<z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean, z.ZodNull]>>>;
}, z.core.$strip>, z.ZodObject<{
  type: z.ZodLiteral<"ref">;
  sourceKey: z.ZodString;
  columns: z.ZodArray<z.ZodObject<{
    key: z.ZodString;
    label: z.ZodOptional<z.ZodString>;
    type: z.ZodEnum<{
      boolean: "boolean";
      date: "date";
      datetime: "datetime";
      number: "number";
      string: "string";
    }>;
    format: z.ZodOptional<z.ZodObject<{
      style: z.ZodOptional<z.ZodEnum<{
        currency: "currency";
        decimal: "decimal";
        percent: "percent";
        unit: "unit";
      }>>;
      currency: z.ZodOptional<z.ZodString>;
      unit: z.ZodOptional<z.ZodString>;
      notation: z.ZodOptional<z.ZodEnum<{
        compact: "compact";
        standard: "standard";
      }>>;
      signDisplay: z.ZodOptional<z.ZodEnum<{
        always: "always";
        auto: "auto";
        exceptZero: "exceptZero";
        never: "never";
      }>>;
      minimumFractionDigits: z.ZodOptional<z.ZodInt>;
      maximumFractionDigits: z.ZodOptional<z.ZodInt>;
      useGrouping: z.ZodOptional<z.ZodBoolean>;
      dateStyle: z.ZodOptional<z.ZodEnum<{
        full: "full";
        long: "long";
        medium: "medium";
        short: "short";
      }>>;
      timeStyle: z.ZodOptional<z.ZodEnum<{
        full: "full";
        long: "long";
        medium: "medium";
        short: "short";
      }>>;
    }, z.core.$strict>>;
    align: z.ZodOptional<z.ZodEnum<{
      center: "center";
      left: "left";
      right: "right";
    }>>;
    unit: z.ZodOptional<z.ZodString>;
  }, z.core.$strip>>;
}, z.core.$strip>, z.ZodObject<{
  type: z.ZodLiteral<"url">;
}, z.core.$loose>], "type">;
type ColumnType = z.output<typeof columnTypeSchema>;
type Column = z.output<typeof columnSchema>;
type Cell = z.output<typeof cellSchema>;
type Row = z.output<typeof rowSchema>;
type InlineDataset = z.output<typeof inlineDatasetSchema>;
type RefDataset = z.output<typeof refDatasetSchema>;
type UrlDataset = z.output<typeof urlDatasetSchema>;
type Dataset = z.output<typeof datasetSchema>;
/**
 * Whether a cell value matches its column type (ADR 0002 "行の扱い").
 * `null` is the missing value and is valid for every type. Renderers treat invalid cells as missing.
 */
export declare function isCellValueValid(type: ColumnType, value: unknown): boolean;
/** Filter wire shape, defined in v0.1 and applied from v0.2 (ADR 0002). No `x-*` keys. */
declare const filterSchema: z.ZodObject<{
  id: z.ZodString;
  type: z.ZodEnum<{
    date_range: "date_range";
    multi_select: "multi_select";
    search: "search";
    select: "select";
  }>;
  label: z.ZodOptional<z.ZodString>;
  options: z.ZodOptional<z.ZodArray<z.ZodString>>;
  bindings: z.ZodArray<z.ZodObject<{
    dataset: z.ZodString;
    field: z.ZodString;
  }, z.core.$strict>>;
}, z.core.$strict>;
type Filter = z.output<typeof filterSchema>;
declare const metaSchema: z.ZodObject<{
  title: z.ZodString;
  subtitle: z.ZodOptional<z.ZodString>;
  generatedAt: z.ZodOptional<z.ZodISODateTime>;
  locale: z.ZodOptional<z.ZodString>;
  currency: z.ZodOptional<z.ZodString>;
  timezone: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
type Meta = z.output<typeof metaSchema>;
interface DocumentSchemaOptions {
  /** Registered custom blocks. When given, only these custom block names are valid. */
  blocks?: readonly SchemaBlockDefinition[];
}
/**
 * The strict authoring schema of a whole document (the recursive tree).
 * Used for the published JSON Schema and the Zod/Ajv parity test. The runtime parser
 * (`safeParseDocument`) validates block by block instead and never fails on one bad block.
 */
export declare function documentSchema(options?: DocumentSchemaOptions): z.ZodType<DistillDocument>;
/** A Distill document as written by a batch job (schema v1). `x-*` keys are allowed but untyped. */
interface DistillDocument {
  $schema?: string;
  version: "1";
  minRenderer?: string;
  meta: Meta;
  datasets?: Record<string, Dataset>;
  filters?: Filter[];
  root: ContainerBlockInput;
}
/** Allow-listed Intl options (ADR 0002 B "整形"). */
declare const formatSchema: z.ZodObject<{
  style: z.ZodOptional<z.ZodEnum<{
    currency: "currency";
    decimal: "decimal";
    percent: "percent";
    unit: "unit";
  }>>;
  currency: z.ZodOptional<z.ZodString>;
  unit: z.ZodOptional<z.ZodString>;
  notation: z.ZodOptional<z.ZodEnum<{
    compact: "compact";
    standard: "standard";
  }>>;
  signDisplay: z.ZodOptional<z.ZodEnum<{
    always: "always";
    auto: "auto";
    exceptZero: "exceptZero";
    never: "never";
  }>>;
  minimumFractionDigits: z.ZodOptional<z.ZodInt>;
  maximumFractionDigits: z.ZodOptional<z.ZodInt>;
  useGrouping: z.ZodOptional<z.ZodBoolean>;
  dateStyle: z.ZodOptional<z.ZodEnum<{
    full: "full";
    long: "long";
    medium: "medium";
    short: "short";
  }>>;
  timeStyle: z.ZodOptional<z.ZodEnum<{
    full: "full";
    long: "long";
    medium: "medium";
    short: "short";
  }>>;
}, z.core.$strict>;
type Format = z.output<typeof formatSchema>;
interface FormatContext {
  /** meta.currency, used when format.currency is absent. */
  currency?: string | undefined;
  /** Column type when the format belongs to a column. */
  columnType?: string | undefined;
}
/**
 * Combinations that are individually valid but cannot be rendered as written.
 * Returns human-readable problems; an empty array means the format is usable.
 */
export declare function checkFormatCombination(format: Format, ctx?: FormatContext): string[];
export declare const SCHEMA_URL = "https://8sk-tty.github.io/distill/schema/v1.json";
type JSONSchema = Record<string, unknown>;
/**
 * The published JSON Schema of a document (strict: unknown keys are rejected, `x-*` allowed
 * on documents, blocks, datasets and columns). Pass `blocks` to include registered custom blocks.
 */
export declare function toJSONSchema(options?: DocumentSchemaOptions): JSONSchema;
/**
 * JSON Schema of `insightSchema`, for LLM strict structured output.
 * No `$schema` key, since some providers reject it.
 */
export declare function insightJsonSchema(): JSONSchema;
/** Final v1 shape of `layout` (ADR 0002 B). */
declare const layoutSchema: z.ZodObject<{
  colSpan: z.ZodOptional<z.ZodInt>;
  narrow: z.ZodOptional<z.ZodObject<{
    colSpan: z.ZodOptional<z.ZodInt>;
    order: z.ZodOptional<z.ZodInt>;
    hidden: z.ZodOptional<z.ZodBoolean>;
  }, z.core.$strict>>;
  medium: z.ZodOptional<z.ZodObject<{
    colSpan: z.ZodOptional<z.ZodInt>;
    order: z.ZodOptional<z.ZodInt>;
    hidden: z.ZodOptional<z.ZodBoolean>;
  }, z.core.$strict>>;
  dashboard: z.ZodOptional<z.ZodObject<{
    colSpan: z.ZodOptional<z.ZodInt>;
    order: z.ZodOptional<z.ZodInt>;
  }, z.core.$strict>>;
  report: z.ZodOptional<z.ZodObject<{
    colSpan: z.ZodOptional<z.ZodInt>;
    order: z.ZodOptional<z.ZodInt>;
  }, z.core.$strict>>;
  slides: z.ZodOptional<z.ZodObject<{
    colSpan: z.ZodOptional<z.ZodInt>;
    order: z.ZodOptional<z.ZodInt>;
    template: z.ZodOptional<z.ZodEnum<{
      cover: "cover";
      hero: "hero";
      "kpi-chart": "kpi-chart";
      "two-column": "two-column";
    }>>;
  }, z.core.$strict>>;
}, z.core.$strict>;
declare const modeSchema: z.ZodEnum<{
  dashboard: "dashboard";
  report: "report";
  slides: "slides";
}>;
declare const printSchema: z.ZodObject<{
  maxRows: z.ZodOptional<z.ZodInt>;
  breakBefore: z.ZodOptional<z.ZodBoolean>;
  keepTogether: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>;
type Layout = z.output<typeof layoutSchema>;
type Mode = z.output<typeof modeSchema>;
type PrintOptions = z.output<typeof printSchema>;
type DiagnosticCode = "document_not_object" | "unsupported_version" | "root_invalid" | "block_envelope_invalid" | "block_invalid" | "unknown_block_type" | "unknown_value" | "unknown_custom_block" | "root_not_container" | "unknown_key" | "field_dropped" | "filter_invalid" | "dataset_invalid" | "unknown_dataset_type" | "duplicate_id" | "dataset_missing" | "dataset_unusable" | "chart_ref_dataset" | "column_not_found" | "table_reference_removed" | "format_combination" | "switch_default_not_found" | "locale_invalid" | "timezone_invalid" | "renderer_too_old";
type DiagnosticSeverity = "error" | "warning";
type DiagnosticCategory = "structural" | "semantic";
type DiagnosticPath = (string | number)[];
interface Diagnostic {
  code: DiagnosticCode;
  /**
   * "warning": a tolerated problem. Either a newer document may legitimately contain it (unknown
   * keys, types, values), or the parser repaired it by dropping a field, a format or a reference.
   * The unit may still fall back. "error": a block or dataset cannot be used as written.
   * Strict mode reports every problem as an error.
   */
  severity: DiagnosticSeverity;
  /** "structural": the JSON Schema can express it. "semantic": cross-references and combinations. */
  category: DiagnosticCategory;
  /** Location in the input document, e.g. ["root", "children", 2, "props", "x"]. */
  path: DiagnosticPath;
  message: string;
  /** Id of the block the diagnostic belongs to, when known. */
  blockId?: string;
}
interface OkBlockNode {
  status: "ok";
  /** Structural path, e.g. "root.children[2]". */
  path: string;
  block: Block;
  /** Children of containers (empty for other blocks). */
  children: BlockNode[];
}
interface InvalidBlockNode {
  status: "invalid";
  path: string;
  /** Raw id/type/title when they could be read, for the fallback display. */
  id?: string;
  type?: string;
  title?: string;
  reason: DiagnosticCode;
  message: string;
}
type BlockNode = OkBlockNode | InvalidBlockNode;
type DatasetEntry = {
  status: "ok";
  dataset: Dataset;
} | {
  status: "invalid";
  reason: DiagnosticCode;
  message: string;
};
interface ParsedDocument {
  $schema?: string;
  version: "1";
  minRenderer?: string;
  meta: Meta;
  datasets: Record<string, DatasetEntry>;
  /** Filters with a valid shape. Applied by renderers from v0.2. */
  filters: Filter[];
  root: BlockNode;
}
type ParseResult = {
  success: true;
  document: ParsedDocument;
  diagnostics: Diagnostic[];
  /** Whether `rendererVersion` satisfies `minRenderer`. Undefined when `rendererVersion` is absent or not valid semver. */
  rendererSatisfied: boolean | undefined;
} | {
  success: false;
  diagnostics: Diagnostic[];
};
/**
 * Options for `safeParseDocument`.
 *
 * The schema package validates the v1 shape and is not tied to what a renderer version can draw.
 * Values that are valid v1 but not yet supported by a renderer (reserved `chartType` values, `url`
 * datasets, `filters` before v0.2, `control: "segmented"`, `mode: "slides"`) parse without
 * diagnostics; the renderer shows the fallback or warning for them.
 */
interface ParseOptions {
  /** Strict mode (Playground, CLI): unknown keys and forward-compatible problems become errors. */
  strict?: boolean;
  /** Version of `@8sk-tty/distill` doing the rendering (semver), checked against `minRenderer`. */
  rendererVersion?: string;
  /** Registered custom blocks. Custom blocks whose name is not registered fall back. */
  blocks?: readonly SchemaBlockDefinition[];
}
export declare class DistillParseError extends Error {
  readonly diagnostics: Diagnostic[];
  constructor(diagnostics: Diagnostic[]);
}
/** Nesting deeper than this is treated as an invalid block, so that parsing never overflows the stack. */
export declare const MAX_NESTING_DEPTH = 32;
/**
 * Validates a document without throwing (ADR 0002 A).
 * Only three problems fail the whole document; everything else is isolated to the smallest unit.
 */
export declare function safeParseDocument(input: unknown, options?: ParseOptions): ParseResult;
/** Like `safeParseDocument`, but throws `DistillParseError` when the document cannot be read at all. */
export declare function parseDocument(input: unknown, options?: ParseOptions): ParsedDocument;
export declare function isSemver(value: string): boolean;
/** Compares two semver strings. Returns -1, 0 or 1. Throws on invalid input. */
export declare function compareSemver(a: string, b: string): -1 | 0 | 1;
interface SortSpec {
  field: string;
  dir: "asc" | "desc";
}
/**
 * The single rule for table sorting (ADR 0002): applied to `defaultSort` at load time and to
 * `state.sort[tableId]` before rendering or calling a resolver. Drops fields that are not
 * displayed and repeated fields, keeping the first occurrence.
 */
export declare function sanitizeTableSort(displayedKeys: readonly string[], sort: readonly SortSpec[]): {
  sort: SortSpec[];
  removed: string[];
};
export type { Block, BlockInput, BlockNode, BlockType, Cell, ChartBlock, ChartType, Column, ColumnType, Comparison, ContainerBlockInput, CustomBlock, Dataset, DatasetEntry, Diagnostic, DiagnosticCategory, DiagnosticCode, DiagnosticPath, DiagnosticSeverity, DistillDocument, DocumentSchemaOptions, Filter, Format, GridBlock, InlineDataset, InsightBlock, InsightGeneration, InvalidBlockNode, JSONSchema, KpiGridBlock, KpiItem, Layout, MarkdownBlock, Meta, Mode, OkBlockNode, ParseOptions, ParseResult, ParsedDocument, PrintOptions, RefDataset, Row, SchemaBlockDefinition, Sentiment, SortSpec, SwitchBlock, TableBlock, UrlDataset };