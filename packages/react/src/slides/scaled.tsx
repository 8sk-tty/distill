import { useState, type ReactNode } from "react";
import { useIsomorphicLayoutEffect } from "../layout/tier.ts";
import { SLIDE_HEIGHT_PX, SLIDE_WIDTH_PX } from "./slide.tsx";

/** A slide scaled to the width of its place, 16:9 (screen only). */
export function Scaled({ children }: { children: ReactNode }): ReactNode {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  useIsomorphicLayoutEffect(() => {
    if (!box) return;
    const read = () => {
      // A hidden box keeps the last scale.
      if (box.clientWidth > 0) setScale(box.clientWidth / SLIDE_WIDTH_PX);
    };
    read();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(read);
    observer.observe(box);
    return () => observer.disconnect();
  }, [box]);
  return (
    <div
      ref={setBox}
      className="ds:border ds:border-border"
      style={{
        position: "relative",
        width: "100%",
        aspectRatio: `${SLIDE_WIDTH_PX} / ${SLIDE_HEIGHT_PX}`,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        {children}
      </div>
    </div>
  );
}
