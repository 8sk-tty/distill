/**
 * Public entry of `@8sk-tty/distill` (client module; the build adds "use client").
 * Owned by the orchestrator for M1: add exports only through the orchestrator.
 * Server-side functions (parseDocument, toJSONSchema...) come from `@8sk-tty/distill-schema`.
 */
export { DistillRenderer } from "./renderer/distill-renderer.tsx";
export { defineBlock } from "./renderer/registry.ts";
export { useDistillPrint } from "./print/pipeline/index.ts";
export { VERSION } from "./version.ts";
export type {
  ApplyBlockEditResult,
  BlockComponentProps,
  BlockDefinition,
  BlockEdit,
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
  DistillState,
  DocumentTheme,
  FilterState,
  FilterValue,
  Format,
  Formatters,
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
  SettleStatus,
  SortSpec,
  Target,
  Theme,
  Tier,
  UseDistillPrint,
} from "./types.ts";
