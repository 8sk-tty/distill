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
  BlockComponentProps,
  BlockDefinition,
  Cell,
  Column,
  DatasetState,
  Diagnostic,
  DistillDocument,
  DistillErrorEvent,
  DistillHandle,
  DistillRendererProps,
  DistillState,
  FilterState,
  FilterValue,
  Format,
  Formatters,
  InlineDatasetState,
  Mode,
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
  Row,
  RowState,
  SettleStatus,
  SortSpec,
  Target,
  Theme,
  Tier,
  UseDistillPrint,
} from "./types.ts";
