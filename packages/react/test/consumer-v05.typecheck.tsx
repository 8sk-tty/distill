// Compile-only: the v0.5 Renderer contracts (design v1/m5.md 3.3 - 3.6 and section 4). Checked by `tsc`.
import type { ComponentType, ReactNode } from "react";
import type {
  BlockClickEvent,
  BlockErrorSlotProps,
  BlockHeaderSlotProps,
  BlockStateSlotProps,
  DistillRendererProps,
  DistillSlots,
  InitialData,
  InitialQuery,
  Mode,
  RendererDiagnosticCode,
  ResolverResult,
  Row,
  SlotBlockInfo,
  Target,
  Tier,
  UrlRequest,
  UrlResult,
} from "../src/index.ts";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;
/** Flattens intersections, so that `Equal` compares the members. */
type Flat<T> = { [K in keyof T]: T[K] };

type Info = {
  id: string;
  type: string;
  title?: string;
  description?: string;
  mode: Mode;
  target: Target;
  tier: Tier;
};
type Native = MouseEvent | KeyboardEvent | PointerEvent;

export type Checks = [
  Expect<
    Equal<
      DistillSlots,
      {
        blockHeader?: ComponentType<BlockHeaderSlotProps>;
        blockLoading?: ComponentType<BlockStateSlotProps>;
        blockEmpty?: ComponentType<BlockStateSlotProps>;
        blockError?: ComponentType<BlockErrorSlotProps>;
      }
    >
  >,
  Expect<Equal<SlotBlockInfo, Info>>,
  Expect<
    Equal<
      Flat<BlockHeaderSlotProps>,
      Flat<Info & { headingLevel: 2 | 3 | 4 | 5 | 6; children: ReactNode }>
    >
  >,
  Expect<Equal<Flat<BlockStateSlotProps>, Flat<Info & { children: ReactNode }>>>,
  Expect<
    Equal<Flat<BlockErrorSlotProps>, Flat<Info & { children: ReactNode; retry?: () => void }>>
  >,
  Expect<
    Equal<
      BlockClickEvent,
      | {
          kind: "chart_mark";
          blockId: string;
          blockType: "chart";
          row: Readonly<Row>;
          field: string;
          native: Native;
          // v1 (M6): set for a click in a replica of a repeat.
          repeat?: { index: number; value: string | number | boolean };
        }
      | {
          kind: "table_row";
          blockId: string;
          blockType: "table";
          row: Readonly<Row>;
          index: number;
          native: Native;
          // v1 (M6): set for a click in a replica of a repeat.
          repeat?: { index: number; value: string | number | boolean };
        }
      | {
          kind: "kpi_item";
          blockId: string;
          blockType: "kpi_grid";
          index: number;
          native: Native;
          // v1 (M6): set for a click in a replica of a repeat.
          repeat?: { index: number; value: string | number | boolean };
        }
    >
  >,
  Expect<Equal<InitialData, { query: InitialQuery; result: ResolverResult }[]>>,
  Expect<
    Equal<
      UrlRequest,
      {
        url: string;
        format: "json" | "csv";
        datasetKey: string;
        purpose: "screen" | "print";
        signal: AbortSignal;
      }
    >
  >,
  Expect<Equal<UrlResult, { rows: Row[] }>>,
  Expect<Equal<DistillRendererProps["slots"], DistillSlots | undefined>>,
  Expect<
    Equal<DistillRendererProps["onBlockClick"], ((event: BlockClickEvent) => void) | undefined>
  >,
  Expect<Equal<DistillRendererProps["initialData"], InitialData | undefined>>,
  Expect<
    Equal<
      DistillRendererProps["urlHandler"],
      ((request: UrlRequest) => Promise<UrlResult>) | undefined
    >
  >,
  Expect<Equal<DistillRendererProps["allowedUrls"], readonly string[] | undefined>>,
];

export const codes: RendererDiagnosticCode[] = [
  "slot_error",
  "initial_data_unused",
  "url_not_allowed",
  "url_handler_missing",
];
