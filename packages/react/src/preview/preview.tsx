// The A4 page preview (m4.md 3.7): the print tree of the report drawn on screen over sheets of paper.
// Paper frames are drawn behind the one live tree, and the block that starts a page is pushed down to it.
// The margins and gaps between sheets are masked: a block taller than a page cannot be moved apart, so the strip
// of it that falls under a mask is not shown.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { DEFAULT_READY_TIMEOUT_MS } from "../internal/constants.ts";
import { ATTR } from "../internal/contracts.ts";
import { ReportCoverSlot } from "../print/pipeline/cover-slot.tsx";
import { useReadinessHold } from "../ready/index.tsx";
import { useRenderContext } from "../renderer/context.ts";
import {
  InternalsContext,
  PRINT_COPY_ATTR,
  useInternals,
  type RendererInternals,
} from "../renderer/internals.ts";
import { PrintCopy } from "../renderer/print-copy.tsx";
import { rootAttributes } from "../renderer/root.ts";
import { buildGenerationKey } from "../renderer/stability.ts";
import { resolveRootTheme, useColorScheme } from "../theme/index.ts";
import {
  GAP_PX,
  layoutSheets,
  MARGIN_PX,
  PAPER_HEIGHT_PX,
  PAPER_WIDTH_PX,
  paperTop,
} from "./sheets.ts";

export function Preview(): ReactNode {
  const ctx = useRenderContext();
  const internals = useInternals();
  const outerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(PAPER_WIDTH_PX);
  const [pages, setPages] = useState(1);
  // The same key as the copy's readiness generation; the screen root waits until this one is paginated.
  const key = buildGenerationKey({
    version: internals.documentVersion,
    mode: "report",
    target: "print",
    state: ctx.state,
  });
  const [paginated, setPaginated] = useState<string>();
  useReadinessHold(`page-preview:${key}`, paginated !== key);
  const scheduleRef = useRef<() => void>(undefined);

  useEffect(() => {
    const stage = stageRef.current;
    const content = contentRef.current;
    if (!stage || !content) return;
    let queued: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      queued = undefined;
      // The copy marks itself once its blocks, fonts and charts have settled.
      const copy = content.querySelector(`[${PRINT_COPY_ATTR}]`);
      if (!copy?.hasAttribute(ATTR.ready)) return;
      // Not displayed (an inactive tab): there is nothing to measure, and holding until the panel is shown would
      // time out. Release the hold and keep the last layout; showing the panel runs this again.
      if (content.getClientRects().length === 0) {
        setPaginated(key);
        return;
      }
      setPages(layoutSheets(stage, content));
      setPaginated(key);
    };
    // One run per task, however many mutations: a run can itself make the drawn tree change.
    const schedule = () => {
      queued ??= setTimeout(run);
    };
    const observer = new MutationObserver(schedule);
    // Not `style`: the pushes of the pagination itself must not start it again.
    observer.observe(content, {
      subtree: true,
      childList: true,
      characterData: true,
      attributeFilter: [ATTR.ready],
    });
    scheduleRef.current = schedule;
    schedule();
    return () => {
      observer.disconnect();
      clearTimeout(queued);
    };
  }, [key]);

  useEffect(() => {
    const outer = outerRef.current;
    if (!outer || typeof ResizeObserver === "undefined") return;
    let shown = outer.clientWidth > 0;
    const observer = new ResizeObserver(() => {
      setWidth(outer.clientWidth);
      // Shown after being hidden: what was not measured then is measured now.
      if (!shown && outer.clientWidth > 0) scheduleRef.current?.();
      shown = outer.clientWidth > 0;
    });
    observer.observe(outer);
    return () => observer.disconnect();
  }, []);

  // The copy gives up on a block that never settles before the root does, so that the root does not expire the
  // preview's own hold: the timeout is reported once, against the block, and the pages are laid out before ready.
  const copyInternals = useMemo<RendererInternals>(
    () => ({ ...internals, readyTimeout: earlierTimeout(internals.readyTimeout) }),
    [internals],
  );
  // One element, so that a new page count does not render the whole tree again.
  const copy = useMemo(() => <PrintCopy mode="report" purpose="screen" />, []);
  const scale = Math.min(1, width / PAPER_WIDTH_PX) || 1;
  const height = paperTop(pages) - GAP_PX;
  const papers = Array.from({ length: pages }, (_, i) => i);
  return (
    <div ref={outerRef} data-distill-page-preview="">
      <p data-distill-preview-notice="">{ctx.messages.pagePreviewNotice}</p>
      <div data-distill-preview-viewport="" style={{ height: height * scale }}>
        <div
          ref={stageRef}
          data-distill-preview-stage=""
          style={{
            width: PAPER_WIDTH_PX,
            height,
            left: Math.max(0, (width - PAPER_WIDTH_PX) / 2),
            transform: scale < 1 ? `scale(${scale})` : "none",
          }}
        >
          {papers.map((i) => (
            <div
              key={i}
              aria-hidden="true"
              data-distill-preview-paper=""
              style={{ top: paperTop(i), height: PAPER_HEIGHT_PX }}
            />
          ))}
          <div ref={contentRef} data-distill-preview-content="">
            <PreviewCover />
            <InternalsContext.Provider value={copyInternals}>{copy}</InternalsContext.Provider>
          </div>
          {papers.slice(1).map((paper) => (
            <div
              key={paper}
              aria-hidden="true"
              data-distill-preview-mask=""
              style={
                {
                  top: paperTop(paper) - GAP_PX - MARGIN_PX,
                  height: MARGIN_PX * 2 + GAP_PX,
                  "--ds-preview-margin": `${MARGIN_PX}px`,
                } as CSSProperties
              }
            />
          ))}
          {papers.map((i) => (
            <div
              key={i}
              aria-hidden="true"
              data-distill-preview-frame=""
              style={{ top: paperTop(i), height: PAPER_HEIGHT_PX }}
            />
          ))}
          {papers.map((i) => (
            <span
              key={i}
              data-distill-preview-label=""
              style={{ top: paperTop(i) + PAPER_HEIGHT_PX - MARGIN_PX }}
            >
              {ctx.messages.pagePreviewPage.replace("{n}", String(i + 1))}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The root's deadline (normalised as the readiness provider does) less up to a second. */
function earlierTimeout(ms: number): number {
  const timeout = Number.isFinite(ms) && ms >= 0 ? ms : DEFAULT_READY_TIMEOUT_MS;
  return timeout - Math.min(1000, timeout / 2);
}

/**
 * The report cover, which the print copy draws only for a real print. Drawn here as part of the preview,
 * without the page-number stylesheet (`@page` rules belong to a print, not to the page on screen).
 */
function PreviewCover(): ReactNode {
  const ctx = useRenderContext();
  const internals = useInternals();
  const theme = useMemo(
    () => resolveRootTheme({ ...internals.themeInput, target: "print" }),
    [internals.themeInput],
  );
  const scheme = useColorScheme(theme.colorScheme);
  const asPrint = useMemo<RendererInternals>(
    () => ({ ...internals, dataPurpose: "print" }),
    [internals],
  );
  const report = ctx.document.report;
  if (!report?.cover) return null;
  return (
    <div
      className="ds-root"
      style={theme.style as CSSProperties}
      {...{
        [ATTR.mode]: "report",
        [ATTR.target]: "print",
        [ATTR.tier]: "print",
        [ATTR.theme]: ctx.theme,
        ...rootAttributes({ dir: ctx.dir, density: "comfortable", scheme }),
      }}
    >
      <InternalsContext.Provider value={asPrint}>
        <ReportCoverSlot
          meta={ctx.document.meta}
          report={{ ...report, pageNumbers: false }}
          formatters={ctx.formatters}
          messages={ctx.messages}
        />
      </InternalsContext.Provider>
    </div>
  );
}
