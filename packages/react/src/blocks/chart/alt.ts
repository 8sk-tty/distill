// The alt text of a chart (m3.md 3.15). Only the type, the title, the series names and the row count go in
// (R1: no data value), or the document's own `props.alt`.
import { interpolate } from "../../i18n/index.ts";
import type { Messages } from "../../i18n/messages-type.ts";

function chartTypeName(messages: Messages, chartType: string): string {
  switch (chartType) {
    case "bar":
      return messages.chartTypeBar;
    case "line":
      return messages.chartTypeLine;
    case "area":
      return messages.chartTypeArea;
    case "pie":
      return messages.chartTypePie;
    case "heatmap":
      return messages.chartTypeHeatmap;
    case "funnel":
      return messages.chartTypeFunnel;
    case "waterfall":
      return messages.chartTypeWaterfall;
    case "scatter":
      return messages.chartTypeScatter;
    case "donut":
      return messages.chartTypeDonut;
    default:
      return chartType;
  }
}

export function chartAltText(input: {
  messages: Messages;
  chartType: string;
  title: string | undefined;
  seriesNames: readonly string[];
  rowCount: number;
  /** `props.alt`: used as written (trimmed) when it has any text. */
  alt?: string | undefined;
}): string {
  const { messages } = input;
  const own = input.alt?.trim();
  if (own) return own;
  const title = input.title?.trim();
  const vars = {
    type: chartTypeName(messages, input.chartType),
    series: input.seriesNames.join(messages.chartAltSeriesSeparator),
    count: input.rowCount,
  };
  return title
    ? interpolate(messages.chartAltWithTitle, { ...vars, title })
    : interpolate(messages.chartAltNoTitle, vars);
}
