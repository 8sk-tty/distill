// STUB (stage 0). Owner from stage 1: T1.1. Keep BlockFrame's props (contracts.ts).
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import type { BlockFrameProps } from "../internal/contracts.ts";
import { ATTR } from "../internal/contracts.ts";
import { DEFAULT_PRINT_MAX_ROWS } from "../internal/constants.ts";
import { useDataset } from "../data/index.tsx";
import { useBlockSettle } from "../ready/index.tsx";
import { getMessages } from "../i18n/index.ts";
import { Fallback } from "../ui/index.tsx";
import type { BlockComponentProps } from "../types.ts";
import { useRenderContext } from "./context.ts";

export function BlockFrame({ node }: BlockFrameProps) {
  const ctx = useRenderContext();
  if (node.status === "invalid") {
    return <Fallback kind="invalid" title={node.title} message={getMessages(ctx.formatters.locale).invalidBlock} blockId={node.id} />;
  }
  const visibility = node.block.visibility;
  if (visibility && !visibility.includes(ctx.mode)) return null;
  return <OkFrame node={node} />;
}

function OkFrame({ node }: { node: OkBlockNode }) {
  const ctx = useRenderContext();
  const b = node.block;
  const data = useDataset(
    b.dataset === undefined
      ? undefined
      : {
          blockId: b.id,
          datasetKey: b.dataset,
          purpose: ctx.target === "print" ? "print" : "screen",
          maxRows: b.print?.maxRows ?? DEFAULT_PRINT_MAX_ROWS,
          sort: ctx.state.sort[b.id] ?? [],
          setSort: (s) => ctx.setSort(b.id, s),
        },
  );
  const reportSettled = useBlockSettle(b.id, false);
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
    content = <C {...common} block={block} childNodes={node.children} renderChild={(n) => <BlockFrame key={n.path} node={n} />} />;
  } else if (b.type === "custom") {
    const def = ctx.registry.custom.get(b.name);
    const C = def?.component;
    content = C ? <C {...common} block={block} /> : null;
  } else {
    const C = ctx.registry.leaves[b.type].component;
    content = <C {...common} block={block} />;
  }
  return <div {...{ [ATTR.block]: b.id, [ATTR.blockStatus]: "ok" }}>{content}</div>;
}
