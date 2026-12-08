import { useEffect, useRef } from "react";
import { ATTR, type FallbackKind } from "../internal/contracts.ts";
import { useBlockSettle } from "../ready/index.tsx";
import { Fallback } from "../ui/index.tsx";

/**
 * A fallback that stands for a block that SHOULD have shown data or content and could not
 * (render error, missing resolver, unusable dataset): it registers for readiness and settles
 * "error", so `data-distill-errors` counts it. `invalid` / `unsupported` fallbacks are tolerated
 * by design (ADR 0002) and are plain `<Fallback>`s that never register.
 */
export function SettlingFallback(props: {
  settleKey: string;
  kind: FallbackKind;
  title?: string | undefined;
  message: string;
  blockId?: string | undefined;
  /** Runs after commit, again whenever `shownKey` changes (e.g. reports `resolver_missing`). */
  onShown?: (() => void) | undefined;
  /**
   * The current document version. The fallback stays mounted across versions while the reporter
   * is recreated per version, so `onShown` must run again for the new one (R2: from an effect,
   * never during render; report() dedupes by code + path inside a version).
   */
  shownKey?: unknown;
}) {
  const { settleKey, kind, title, message, blockId } = props;
  const settle = useBlockSettle(settleKey, true, [kind, message]);
  const settleRef = useRef(settle);
  settleRef.current = settle;
  const shownRef = useRef(props.onShown);
  shownRef.current = props.onShown;
  useEffect(() => {
    settleRef.current("error");
  }, [kind, message, settleKey]);
  useEffect(() => {
    shownRef.current?.();
  }, [kind, message, settleKey, props.shownKey]);
  return (
    <div {...{ [ATTR.block]: blockId ?? settleKey, [ATTR.blockStatus]: "error" }}>
      <Fallback kind={kind} title={title} message={message} blockId={blockId} />
    </div>
  );
}
