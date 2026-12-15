import { useEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from "react";
import {
  checkImageSrc,
  parseImageOrigins,
  warnInvalidImageOrigins,
} from "../../internal/origin.ts";
import type { Messages } from "../../internal/contracts.ts";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import type { BlockComponentProps, Target } from "../../types.ts";
import { useBlockDiagnostic } from "../diagnostic-path.ts";

interface ImageProps {
  src: string;
  /** "" marks a decorative image. */
  alt: string;
  caption?: string;
  width?: number;
  height?: number;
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
    ) : (
      <div
        data-distill-image-state={state}
        style={
          width !== undefined && height !== undefined
            ? { aspectRatio: style.aspectRatio }
            : undefined
        }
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
 * Readiness: the block is async. It settles with the picture's `load` or `error` (a blocked one
 * settles at once, as an error: nothing could be shown). In print it also waits for `decode()`, so a
 * snapshot is taken from a decoded bitmap. The element may have finished loading before this effect
 * attached its listeners (a data URI, the cache, hydration), so `complete` is read first.
 */
export function Image({ block, target, reportSettled }: BlockComponentProps<ImageProps>) {
  const { src } = block.props;
  const { messages, imageOrigins } = useBlockEnvironment();
  const diagnose = useBlockDiagnostic(block.id);

  const parsed = useMemo(() => parseImageOrigins(imageOrigins), [imageOrigins]);
  const kind = useMemo(() => checkImageSrc(src, parsed.origins), [src, parsed]);
  useEffect(() => warnInvalidImageOrigins(parsed.invalid), [parsed]);

  // The `src` that failed to load: a new `src` starts again without a reset effect.
  const [failedSrc, setFailedSrc] = useState<string | undefined>(undefined);
  const blocked = kind === "blocked";
  const state: ImageState = blocked ? "blocked" : failedSrc === src ? "failed" : "ok";

  const latest = useRef(reportSettled);
  useEffect(() => {
    latest.current = reportSettled;
  });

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
  useEffect(() => {
    if (blocked) {
      latest.current("error");
      return;
    }
    const img = imgRef.current;
    if (img === null) return;
    let alive = true;
    const fail = () => {
      if (!alive) return;
      setFailedSrc(src);
      latest.current("error");
    };
    const loaded = () => {
      if (target === "print") {
        // `decode()` rejects for a broken image too.
        img.decode().then(() => {
          if (alive) latest.current("success");
        }, fail);
      } else if (alive) latest.current("success");
    };
    if (img.complete) {
      if (img.naturalWidth > 0) loaded();
      else fail();
    }
    img.addEventListener("load", loaded);
    img.addEventListener("error", fail);
    return () => {
      alive = false;
      img.removeEventListener("load", loaded);
      img.removeEventListener("error", fail);
    };
  }, [blocked, src, target]);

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
