// Whether a `repeat` is drawn as one fallback card instead of its replicas: the plan takes it as one
// block and the pre-plan fetch asks for nothing on its behalf.
import type { OkBlockNode, ParsedDocument } from "@8sk-tty/distill-schema";
import type { Messages } from "../i18n/messages-type.ts";
import { datasetUnavailable, type UrlAccess } from "../renderer/dataset-unavailable.ts";
import type { RendererInternals } from "../renderer/internals.ts";
import { detectMissingResolver } from "../renderer/request.ts";

/** A dataset that is missing or unusable is not asked here: such a repeat has no replicas anyway. */
export function isBareRepeat(
  document: ParsedDocument,
  node: OkBlockNode,
  internals: RendererInternals,
  access: UrlAccess,
  messages: Messages,
): boolean {
  return (
    detectMissingResolver(
      document,
      node.block,
      internals.resolverKeys,
      internals.cursorResolverKeys,
      internals.rowsResolverKeys,
    ) !== undefined ||
    datasetUnavailable({ document, block: node.block, access, messages }) !== undefined
  );
}
