import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from "react";
import {
  checkImageSrc,
  parseImageOrigins,
  warnInvalidImageOrigins,
} from "../../internal/origin.ts";
import type { Messages } from "../../internal/contracts.ts";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import type { BlockComponentProps, SettleStatus, Target } from "../../types.ts";
import { useBlockDiagnostic } from "../diagnostic-path.ts";
import { ErrorSlot, ThumbnailContext } from "../../ui/block-slots.tsx";

interface ImageProps {
  src: string;
  /** "" marks a decorative image. */
  alt: string;
  caption?: string;
  width?: number;
  height?: number;
}

/** What the block settled as, and for which `src`. */
export interface KeptOutcome {
  src: string;
  status: SettleStatus;
}

/**
 * The kept result to send again, or nothing. The frame resets a block to "pending" when its inputs
 * change and the picture does not load again, so the result is sent again; but only for the `src` it
 * belongs to. After a `src` change the old result must not reach the new epoch: the controller keeps
 * the first status of an epoch, so it would hide the result of the new picture.
 */
export function outcomeToReport(
  kept: KeptOutcome | undefined,
  src: string,
): SettleStatus | undefined {
  return kept !== undefined && kept.src === src ? kept.status : undefined;
}

/**
 * The failed `src` to keep for the `src` now shown. A failure belongs to the `src` that failed: once
 * another one is shown it is forgotten, so a return to the first (A -> B -> A) mounts the `<img>` and
 * tries it again, instead of showing a failure that nothing would ever settle.
 */
export function forgetFailure(failedSrc: string | undefined, src: string): string | undefined {
  return failedSrc === src ? failedSrc : undefined;
}

/**
 * How a block that knows its picture is broken settles. In print the block waited for the picture, so
 * it is an error; on screen the block settled `success` at mount and settling again is the same.
 */
export function statusOnFailure(target: Target): SettleStatus {
  return target === "print" ? "error" : "success";
}

/**
 * Whether a picture that had finished loading before the listeners were attached must be asked to
 * `decode()`. `naturalWidth` of 0 does not mean broken: a picture without an intrinsic size (some
 * SVGs) reports 0 in some browsers. `decode()` tells them apart: it resolves for such a picture and
 * rejects for a broken one. A picture with a size is asked only in print (a snapshot is taken from a
 * decoded bitmap); one still loading is waited for through its `load` / `error` events.
 */
export function needsDecode(
  img: { complete: boolean; naturalWidth: number },
  target: Target,
): boolean {
  return img.complete && (target === "print" || img.naturalWidth === 0);
}

/** What the box shows: the picture, or (instead of it) why there is none. */
export type ImageState = "ok" | "blocked" | "failed";

/** Reserves the picture's shape before it loads, so nothing jumps; the cell's width is the upper limit. */
function boxStyle(width: number | undefined, height: number | undefined): CSSProperties {
  return width !== undefined && height !== undefined
    ? { aspectRatio: `${width} / ${height}`, inlineSize: `min(100%, ${width}px)` }
    : {};
}

/**
 * The drawing part, without effects (the tests render each state with it). An image that cannot be
 * shown keeps its place: the alt text and a message stand in the frame.
 */
export function ImageView({
  props,
  state,
  target,
  messages,
  imgRef,
}: {
  props: ImageProps;
  state: ImageState;
  target: Target;
  messages: Pick<Messages, "imageBlocked" | "imageLoadFailed">;
  imgRef?: Ref<HTMLImageElement>;
}) {
  const { src, alt, caption, width, height } = props;
  const style = boxStyle(width, height);
  // A slide thumbnail allows no origin on purpose: a blocked image there is not an error for the host.
  const thumbnail = useContext(ThumbnailContext);
  const standIn = (
    <div
      data-distill-image-state={state}
      // The picture's own box (ratio and the width cap): the layout does not jump when it fails.
      style={style}
      className="ds:flex ds:max-w-full ds:min-w-0 ds:flex-col ds:items-start ds:justify-center ds:gap-1 ds:rounded-(--ds-radius) ds:border ds:border-dashed ds:border-(color:--ds-border) ds:bg-(--ds-muted) ds:px-3 ds:py-2 ds:text-sm ds:text-(color:--ds-muted-fg)"
    >
      {alt !== "" && (
        <span dir="auto" className="ds:wrap-anywhere ds:text-(color:--ds-fg)">
          {alt}
        </span>
      )}
      <span>{state === "blocked" ? messages.imageBlocked : messages.imageLoadFailed}</span>
    </div>
  );
  const picture =
    state === "ok" ? (
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        // An empty alt is a decorative image: out of the accessibility tree.
        role={alt === "" ? "presentation" : undefined}
        referrerPolicy="no-referrer"
        decoding="async"
        // Paper (and the snapshot behind Ctrl+P) cannot wait for a scroll: print loads at once.
        loading={target === "print" ? "eager" : "lazy"}
        style={style}
        className="ds:block ds:h-auto ds:max-w-full ds:object-contain"
      />
    ) : thumbnail && state === "blocked" ? (
      standIn
    ) : (
      <ErrorSlot>{standIn}</ErrorSlot>
    );
  if (caption === undefined)
    return <div className="ds:min-w-0 ds:break-inside-avoid">{picture}</div>;
  return (
    <figure className="ds:m-0 ds:flex ds:min-w-0 ds:flex-col ds:gap-1.5 ds:break-inside-avoid">
      {picture}
      <figcaption dir="auto" className="ds:text-sm ds:text-(color:--ds-muted-fg) ds:wrap-anywhere">
        {caption}
      </figcaption>
    </figure>
  );
}

/**
 * An image (m3.md §3.6). Only a base64 data URI, or an https URL on an origin the host listed in
 * `imageOrigins`, becomes an `<img>` (internal/origin.ts); anything else is blocked and reported as
 * `image_src_blocked`. A picture that does not load shows its alt text and `image_load_failed`.
 *
 * Readiness: the block is async. A blocked one settles at once, as an error: nothing could be shown.
 * On screen the picture is `loading="lazy"`, and a lazy picture far below the fold does not start to
 * load until it is scrolled near, so waiting for it would hold the whole document back until
 * `ready_timeout`: on screen the block settles as soon as it is mounted, and a picture that fails
 * later still shows its alt text and reports `image_load_failed`. In print the picture is eager, and
 * the block settles with its `load` (after `decode()`, so a snapshot is taken from a decoded bitmap)
 * or `error`. The element may have finished loading before this effect attached its listeners (a
 * data URI, the cache, hydration), so `complete` is read first (a natural size of 0 is not taken for broken: `decode()` decides, see
 * `needsDecode`). The result is kept with its `src` and
 * sent again when the frame resets the block, never for a different `src` (`outcomeToReport`). A
 * failure is remembered only while its `src` is shown (`forgetFailure`), so A -> B -> A tries A again;
 * and a block whose picture is known to be broken still settles (`statusOnFailure`).
 */
export function Image({ block, target, reportSettled }: BlockComponentProps<ImageProps>) {
  const { src } = block.props;
  const { messages, imageOrigins } = useBlockEnvironment();
  const diagnose = useBlockDiagnostic(block.id);

  const parsed = useMemo(() => parseImageOrigins(imageOrigins), [imageOrigins]);
  const kind = useMemo(() => checkImageSrc(src, parsed.origins), [src, parsed]);
  useEffect(() => warnInvalidImageOrigins(parsed.invalid), [parsed]);

  // The `src` that failed to load. It is forgotten as soon as another `src` is shown (`forgetFailure`;
  // state set during render, which React re-renders at once), so coming back to it tries it again.
  const [failed, setFailedSrc] = useState<string | undefined>(undefined);
  const failedSrc = forgetFailure(failed, src);
  if (failedSrc !== failed) setFailedSrc(failedSrc);
  const blocked = kind === "blocked";
  const state: ImageState = blocked ? "blocked" : failedSrc === src ? "failed" : "ok";

  // What the block settled as, with the `src` it is about. The frame resets a block to "pending" when
  // its inputs change (the tier is measured after the first commit, say) and hands out a new
  // `reportSettled`, and the picture does not load again, so the outcome is kept here and reported
  // again for each new `reportSettled` (`outcomeToReport`: only for the same `src`).
  const outcome = useRef<KeptOutcome | undefined>(undefined);
  const settle = useCallback(
    (status: SettleStatus) => {
      outcome.current = { src, status };
      reportSettled(status);
    },
    [reportSettled, src],
  );
  useEffect(() => {
    // After a `src` change this sends nothing: the load effect below settles the new picture.
    const again = outcomeToReport(outcome.current, src);
    if (again !== undefined) reportSettled(again);
  }, [reportSettled, src]);

  useEffect(() => {
    if (!blocked) return;
    diagnose({
      code: "image_src_blocked",
      field: ["props", "src"],
      message: `image "${block.id}" was not drawn: its src is not a data URI or an https URL on an allowed origin (imageOrigins)`,
    });
  }, [blocked, diagnose, block.id]);

  useEffect(() => {
    if (state !== "failed") return;
    diagnose({
      code: "image_load_failed",
      field: ["props", "src"],
      message: `image "${block.id}" could not be loaded`,
    });
  }, [state, diagnose, block.id]);

  const imgRef = useRef<HTMLImageElement>(null);
  const isFailed = state === "failed";
  useEffect(() => {
    if (blocked) {
      settle("error");
      return;
    }
    const img = imgRef.current;
    if (img === null) {
      // No <img> because this src is known to be broken: the block still settles (never left pending).
      if (isFailed) settle(statusOnFailure(target));
      return;
    }
    let alive = true;
    const inPrint = target === "print";
    const fail = () => {
      if (!alive) return;
      setFailedSrc(src);
      settle(statusOnFailure(target));
    };
    const loaded = () => {
      // `decode()` rejects for a broken image too.
      img.decode().then(() => {
        if (alive) settle("success");
      }, fail);
    };
    // On screen the picture is lazy: do not wait for it (see the block comment).
    if (!inPrint) settle("success");
    // Already complete (a data URI, the cache, hydration): no event will come. Whether it is broken is
    // decided by decode(), not by a natural size of 0 (see `needsDecode`).
    if (needsDecode(img, target)) loaded();
    if (inPrint) img.addEventListener("load", loaded);
    img.addEventListener("error", fail);
    return () => {
      alive = false;
      if (inPrint) img.removeEventListener("load", loaded);
      img.removeEventListener("error", fail);
    };
  }, [blocked, isFailed, src, target, settle]);

  return (
    <ImageView
      props={block.props}
      state={state}
      target={target}
      messages={messages}
      imgRef={imgRef}
    />
  );
}
