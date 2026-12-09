import type { ReactNode } from "react";
import { DataProvider } from "../data/index.tsx";
import type {
  DataStoreOptions,
  ReadinessProviderProps,
  RenderContextValue,
} from "../internal/contracts.ts";
import { ReadinessProvider } from "../ready/index.tsx";
import { RenderContext } from "./context.ts";
import { InternalsContext, type RendererInternals } from "./internals.ts";

/**
 * The providers of the renderer, in ONE fixed order: render context → internals → data →
 * readiness. The same element types sit at the same positions whether or not the document could
 * be read, so editing a document between unreadable and readable never remounts the data store or
 * the readiness controller. For an unreadable document the context and internals are provided as
 * `null` (a marker): `useRenderContext()` / `useInternals()` still throw there, and the data layer
 * falls back to its default locale.
 */
export function ProviderStack(props: {
  ctx: RenderContextValue | undefined;
  internals: RendererInternals;
  dataOptions: DataStoreOptions;
  readiness: Omit<ReadinessProviderProps, "children">;
  children: ReactNode;
}) {
  const { ctx } = props;
  return (
    <RenderContext.Provider value={ctx ?? null}>
      <InternalsContext.Provider value={ctx ? props.internals : null}>
        <DataProvider options={props.dataOptions}>
          <ReadinessProvider {...props.readiness}>{props.children}</ReadinessProvider>
        </DataProvider>
      </InternalsContext.Provider>
    </RenderContext.Provider>
  );
}
