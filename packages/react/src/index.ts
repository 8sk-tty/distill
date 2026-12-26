/**
 * Public entry of `@8sk-tty/distill` (client module; the build adds "use client").
 * Owned by the orchestrator for M1: add exports only through the orchestrator.
 * Server-side functions (parseDocument, toJSONSchema...) come from `@8sk-tty/distill-schema`.
 */
export { DistillRenderer } from "./renderer/distill-renderer.tsx";
// The series colours of the palette presets (m7.md 3.1).
export { PALETTE_PRESETS, type PaletteColors } from "./theme/palettes.ts";
export { defineBlock } from "./renderer/registry.ts";
export { useDistillPrint } from "./print/pipeline/index.ts";
export { rechartsAdapter } from "./blocks/chart/recharts-adapter.tsx";
export { VERSION } from "./version.ts";
export type {
  ApplyBlockEditResult,
  BlockComponentProps,
  BlockClickEvent,
  BlockDefinition,
  BlockEdit,
  BlockErrorSlotProps,
  BlockHeaderSlotProps,
  BlockStateSlotProps,
  Cell,
  Column,
  CursorResolver,
  CursorResolverQuery,
  CursorResolverResult,
  DatasetState,
  Diagnostic,
  DistillDocument,
  DistillErrorEvent,
  DistillHandle,
  DistillRendererProps,
  DistillSlots,
  DistillState,
  DocumentTheme,
  FilterState,
  FilterValue,
  Format,
  Formatters,
  InitialData,
  InitialQuery,
  InlineDatasetState,
  Messages,
  Mode,
  PalettePreset,
  PrintDatasetState,
  PrintStatus,
  ReadyInfo,
  RefDatasetState,
  RendererDiagnostic,
  RendererDiagnosticCode,
  ResolvedCondition,
  ResolvedFilter,
  Resolver,
  ResolverQuery,
  ResolverResult,
  ReviewStatus,
  Row,
  RowState,
  RowsResolver,
  RowsResolverQuery,
  RowsResolverResult,
  SettleStatus,
  SlotBlockInfo,
  SortSpec,
  Target,
  Theme,
  Tier,
  UrlRequest,
  UrlResult,
  UseDistillPrint,
} from "./types.ts";
// The chart adapter API (design v1/m6.md 3.1 and section 4), frozen from 0.6.0.
export type {
  AxisOptions,
  ChartAdapter,
  ChartAdapterProps,
  ChartColor,
  ChartMarks,
  ChartOptions,
  ChartSlice,
  ChartStyle,
  ChartThemeColors,
  ReferenceTone,
  ResolvedField,
  ResolvedSeries,
} from "./blocks/chart/adapter.ts";
