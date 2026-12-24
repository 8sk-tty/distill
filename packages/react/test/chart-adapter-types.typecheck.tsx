// Compile-only: the chart adapter types, frozen after 0.6.0 (design v1/m6.md 3.1 and section 4): fields can only be
// added, so a change that makes this file fail is a breaking one unless it only adds a field. Checked by `tsc`.
import type { Cell, ColumnType, Format, Row } from "@8sk-tty/distill-schema";
import type { ComponentType } from "react";
import {
  type AxisOptions,
  type ChartAdapter,
  type ChartAdapterProps,
  type ChartColor,
  type ChartMarks,
  type ChartOptions,
  type ChartSlice,
  type ChartStyle,
  type ChartThemeColors,
  type DistillRendererProps,
  PALETTE_PRESETS,
  type Mode,
  type ReferenceTone,
  type ResolvedField,
  type ResolvedSeries,
  rechartsAdapter,
  type SettleStatus,
  type Target,
  type Tier,
} from "../src/index.ts";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;
/** Flattens intersections, so that `Equal` compares the members. */
type Flat<T> = { [K in keyof T]: T[K] };

export const builtIn: ChartAdapter = rechartsAdapter;

// The grayscale preset: what a host passes, and what the second series of a line chart then carries.
export const grayscaleProps = {
  palette: "grayscale",
  printPalette: "grayscale",
} satisfies Pick<DistillRendererProps, "palette" | "printPalette">;
export const grayscaleStyle = {
  dash: "6 3",
  marker: "square",
  patternId: "distill-diagonal-1",
} satisfies ChartStyle;
export const grayscaleColors: readonly string[] = PALETTE_PRESETS.grayscale.light;

export type Checks = [
  Expect<Equal<DistillRendererProps["chartAdapters"], readonly ChartAdapter[] | undefined>>,
  Expect<
    Equal<
      Flat<ChartAdapter>,
      {
        name: string;
        supports(chartType: string): boolean;
        supportsOption?(name: string, chartType: string): boolean;
        needsResolvedColor?: boolean;
        component: ComponentType<ChartAdapterProps>;
      }
    >
  >,
  Expect<
    Equal<
      Flat<ResolvedField>,
      {
        key: string;
        label: string;
        type: ColumnType | undefined;
        format: (value: Cell) => string;
        formatSpec?: Format;
      }
    >
  >,
  Expect<
    Equal<
      Flat<ChartStyle>,
      {
        dash?: string;
        marker?: "circle" | "square" | "triangle" | "diamond" | "cross" | "none";
        patternId?: string;
      }
    >
  >,
  Expect<Equal<Flat<ChartColor>, { color: string; resolvedColor?: string }>>,
  Expect<
    Equal<
      Flat<ResolvedSeries>,
      Flat<ResolvedField & ChartColor & { hidden: boolean; style: ChartStyle }>
    >
  >,
  Expect<
    Equal<
      Flat<ChartThemeColors>,
      Record<
        "fg" | "bg" | "mutedFg" | "border" | "card" | "cardFg" | "positive" | "negative",
        ChartColor
      >
    >
  >,
  Expect<
    Equal<
      Flat<ChartSlice>,
      Flat<
        ChartColor & {
          key: string;
          label: string;
          value: number;
          valueText: string;
          percentText?: string | undefined;
          index: number;
          rowIndex: number;
          colorIndex: number;
          style: ChartStyle;
          hidden: boolean;
        }
      >
    >
  >,
  Expect<Equal<ReferenceTone, "neutral" | "positive" | "negative" | "warning">>,
  Expect<
    Equal<
      Flat<ChartMarks["referenceLines"][number]>,
      Flat<
        ChartColor & {
          index: number;
          axis: "x" | "primary" | "secondary";
          value: number | string;
          label?: string | undefined;
          tone: ReferenceTone;
        }
      >
    >
  >,
  Expect<
    Equal<
      ChartMarks["annotations"][number],
      {
        n: number;
        index: number;
        x: string | number;
        series?: string | undefined;
        y?: number | undefined;
        axis: "primary" | "secondary";
        text: string;
      }
    >
  >,
  Expect<
    Equal<
      keyof ChartMarks,
      "referenceLines" | "annotations" | "anchorAxis" | "numbered" | "unmatched"
    >
  >,
  Expect<Equal<Flat<AxisOptions>, { label?: string; min?: number; max?: number; format?: Format }>>,
  Expect<
    Equal<
      ChartOptions,
      {
        series?: {
          field: string;
          type?: "bar" | "line" | "area";
          axis?: "primary" | "secondary";
        }[];
        axes?: { primary?: AxisOptions; secondary?: AxisOptions };
        centerValue?: { value: number | null; label?: string; format?: Format };
        dataLabels?: boolean;
        legend?: "auto" | "top" | "bottom" | "none";
        grid?: "horizontal" | "both" | "none";
      } & Record<string, unknown>
    >
  >,
  Expect<
    Equal<
      Flat<ChartAdapterProps>,
      {
        blockId: string;
        chartType: string;
        x: ResolvedField;
        series: ResolvedSeries[];
        extra: Readonly<Record<string, ResolvedField>>;
        options: Readonly<ChartOptions>;
        marks: ChartMarks;
        slices?: readonly ChartSlice[];
        colorCount: number;
        themeColors: ChartThemeColors;
        toneStyles?: Readonly<Record<"increase" | "decrease" | "total", ChartStyle>>;
        stacked: boolean;
        rows: readonly Readonly<Row>[];
        axisFormat: Readonly<Partial<Record<"primary" | "secondary", Format>>>;
        formatNumber(value: number | null, format?: Format): string;
        width: number;
        height: number;
        mode: Mode;
        target: Target;
        tier: Tier;
        animate: boolean;
        colorScheme: "light" | "dark";
        selectedValue?: string;
        selectedValues?: readonly string[];
        selectedField?: string;
        toggles?: boolean;
        onMarkClick?(datum: {
          row: Readonly<Row>;
          field: string;
          native?: MouseEvent | KeyboardEvent | PointerEvent;
        }): void;
        onSettled(status: SettleStatus): void;
        labels: { empty: string; noValue: string };
      }
    >
  >,
];
