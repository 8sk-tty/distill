import type { BlockNode } from "@8sk-tty/distill-schema";
import type { ReactNode } from "react";
import { SlidesDeck } from "../slides/deck.tsx";

/** mode="slides", in place of the root frames of `RendererBody`: the planned deck (slides/**). */
export function SlidesView(_props: { nodes: readonly BlockNode[] }): ReactNode {
  return <SlidesDeck />;
}
