import { getMessages } from "../i18n/index.ts";
import { visibleNodes } from "../layout/index.ts";
import { Banner } from "../ui/index.tsx";
import { BlockFrame } from "./block-frame.tsx";
import { useRenderContext } from "./context.ts";
import { useInternals } from "./internals.ts";
import { rootWidth } from "./root.ts";

/**
 * The document as one tree: the `minRenderer` banner, then the root frames. The screen root and
 * the print copy both render this, each under its own `RenderContext` (mode / target / tier), so
 * what `target="print"` shows is what the print pipeline shows.
 */
export function RendererBody() {
  const ctx = useRenderContext();
  const { minRendererNeeded } = useInternals();
  const messages = getMessages(ctx.formatters.locale);
  return (
    <>
      {minRendererNeeded !== undefined && (
        <Banner tone="warning">
          {messages.rendererTooOld.replace("{version}", minRendererNeeded)}
        </Banner>
      )}
      {/* R3: the root is filtered too, so a hidden root never mounts a frame. */}
      {visibleNodes([ctx.document.root], ctx.mode).map((n) => (
        <BlockFrame key={n.path} node={n} width={rootWidth(ctx.mode, ctx.tier)} />
      ))}
    </>
  );
}
