// Test helper (not a test file): gives a block the renderer context it reads (`report`, the document),
// without the whole renderer. Reports are collected so a test can look at them.
import type { BlockNode } from "@8sk-tty/distill-schema";
import type { ReactElement } from "react";
import type { RenderContextValue } from "../src/internal/contracts.ts";
import { RenderContext } from "../src/renderer/context.ts";
import type { RendererDiagnostic } from "../src/types.ts";

export function withRenderContext(
  element: ReactElement,
  options: { root?: BlockNode; reports?: RendererDiagnostic[] } = {},
): ReactElement {
  const root =
    options.root ??
    ({
      status: "ok",
      path: "root",
      block: { id: "root", type: "grid" },
      children: [],
    } as unknown as BlockNode);
  const value = {
    document: { root },
    report: (d: RendererDiagnostic) => void options.reports?.push(d),
  } as unknown as RenderContextValue;
  return <RenderContext.Provider value={value}>{element}</RenderContext.Provider>;
}
