// STUB (stage 0). Owner from stage 1: T1.1. Keep BlockFrame's props (contracts.ts).
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { useDataset } from "../data/index.tsx";
import { resolveEffectiveSort } from "../data/sort.ts";
import { getMessages } from "../i18n/index.ts";
import { DEFAULT_PRINT_MAX_ROWS } from "../internal/constants.ts";
import { ATTR, type BlockFrameProps, type SpanWidth } from "../internal/contracts.ts";
import { visibleNodes } from "../layout/index.ts";
import { useBlockSettle } from "../ready/index.tsx";
import type { BlockComponentProps } from "../types.ts";
import { Fallback } from "../ui/index.tsx";
import { useRenderContext } from "./context.ts";
import { BlockEnvironmentContext } from "./environment.ts";

export function BlockFrame({ node, width }: BlockFrameProps & { width: SpanWidth }) {
  const ctx = useRenderContext();
  if (node.status === "invalid") {
    return <Fallback kind="invalid" title={node.title} message={getMessages(ctx.formatters.locale).invalidBlock} blockId={node.id} />;
  }
  // R3: hidden blocks are never mounted (containers already filter with visibleNodes).
  if (visibleNodes([node], ctx.mode).length === 0) return null;
  return <OkFrame node={node} width={width} />;
}

function OkFrame({ node, width }: { node: OkBlockNode; width: SpanWidth }) {
  const ctx = useRenderContext();
  const b = node.block;
  const entry = b.dataset !== undefined ? ctx.document.datasets[b.dataset] : undefined;
  const columns = entry?.status === "ok" && (entry.dataset.type === "inline" || entry.dataset.type === "ref") ? entry.dataset.columns : [];
  const data = useDataset(
    b.dataset === undefined
      ? undefined
      : {
          blockId: b.id,
          datasetKey: b.dataset,
          purpose: ctx.target === "print" ? "print" : "screen",
          // R5: maxRows is for tables only.
          maxRows: b.type === "table" ? (b.print?.maxRows ?? DEFAULT_PRINT_MAX_ROWS) : Number.POSITIVE_INFINITY,
          // R4: one owner for the effective sort.
          sort: resolveEffectiveSort(b, columns, ctx.state.sort[b.id]),
          setSort: (s) => ctx.setSort(b.id, s),
        },
  );
  const reportSettled = useBlockSettle(b.id, false, [b, data, width, ctx.mode, ctx.target, ctx.tier]);
  const common: Omit<BlockComponentProps<unknown>, "block"> = {
    data,
    mode: ctx.mode,
    target: ctx.target,
    tier: ctx.tier,
    format: ctx.formatters,
    reportSettled,
  };
  const block = { id: b.id, type: b.type, title: b.title, description: b.description, dataset: b.dataset, props: b.props };
  let content;
  if (b.type === "grid" || b.type === "switch") {
    const C = ctx.registry.containers[b.type];
    content = (
      <C
        {...common}
        block={block}
        childNodes={visibleNodes(node.children, ctx.mode)}
        renderChild={(n, w) => <BlockFrame key={n.path} node={n} width={w} />}
      />
    );
  } else if (b.type === "custom") {
    const C = ctx.registry.custom.get(b.name)?.component;
    content = C ? <C {...common} block={block} /> : null;
  } else {
    const C = ctx.registry.leaves[b.type].component;
    content = <C {...common} block={block} />;
  }
  return (
    <BlockEnvironmentContext.Provider value={{ width, scrollElement: ctx.scrollElement, messages: getMessages(ctx.formatters.locale) }}>
      <div {...{ [ATTR.block]: b.id, [ATTR.blockStatus]: "ok" }}>{content}</div>
    </BlockEnvironmentContext.Provider>
  );
}
