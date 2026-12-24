/**
 * One place in a repeat's grid (m6.md 3.2, S16). On screen a replica is mounted once it, or one at
 * most a row of columns before or after it, has come into view, so the next row is always there for
 * Tab and Shift+Tab. Only a real intersection counts as seen: a mounted neighbour mounts no further
 * ones by itself. Until mounted a placeholder of fixed height, headed by the replica's title, stands
 * for it, so it asks for nothing. Once mounted it stays, so its state and focus survive scrolling.
 * Print (and slides) mount every replica without counting as seen. Without IntersectionObserver
 * (server, old host) every replica is mounted, and hydration keeps that. A browser does not run the
 * observer in a hidden document, so ready does not wait for its answer there.
 */
import { scrollerMaxHeightPx } from "../table/constants.ts";
import { KeepReading } from "../table/reading-place.tsx";
import { useRowHeightProbe } from "../table/row-height.tsx";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useBlockHeadingLevel } from "../../containers/section-heading.ts";
import { ATTR } from "../../internal/contracts.ts";
import { useReadinessHold } from "../../ready/index.tsx";
import { TABLE_TOOLBAR_PX } from "../../slides/plan/constants.ts";

const PLACEHOLDER_HEIGHT = 240;

const canObserve = () => typeof IntersectionObserver !== "undefined";
const never = () => () => {};
const isHidden = () => document.visibilityState === "hidden";
const onVisibility = (changed: () => void) => {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
};

/** What the card of a replica holds around and under its title. */
export interface ReplicaCard {
  description: string | undefined;
  /** A CSV button over the rows. */
  toolbar: boolean;
  /** The density's row height: the body is sized from it unless `--distill-row-height` is set. */
  rowHeight: number;
  /** `pagedBy`: a change of that height must not move what is being read. */
  scroller: HTMLElement | undefined;
  /** The source and footnote lines the frame draws under the card, or null. */
  notes: ReactNode;
}

/**
 * Where a drawn card has its title, so that the page does not jump when the card takes its place.
 * With `card` (a replica that will load on its own) it is as tall as that card, so that neither the
 * card's skeleton nor its rows move what follows (S21).
 */
function Placeholder({ title, card }: { title: string; card: ReplicaCard | undefined }) {
  const Heading = `h${useBlockHeadingLevel()}` as const;
  const description = card?.description?.trim() ? card.description : undefined;
  const { height, atMount, probe } = useRowHeightProbe();
  const heading = title.trim() !== "" && (
    <Heading className="ds:m-0 ds:text-(length:--ds-h4-size) ds:leading-[var(--ds-heading-line-height,1.375)] ds:font-semibold">
      {title}
    </Heading>
  );
  const box = (
    <div
      className="ds:box-border ds:flex ds:flex-col ds:gap-[calc(var(--ds-space-unit)*3)] ds:border ds:border-solid ds:border-transparent ds:p-(--ds-card-padding)"
      style={card === undefined ? { height: PLACEHOLDER_HEIGHT } : undefined}
    >
      {description === undefined ? (
        heading
      ) : (
        // The header of ui/card.tsx.
        <div className="ds:flex ds:flex-col ds:gap-1">
          {heading}
          <p className="ds:m-0 ds:text-sm ds:text-(color:--ds-muted-fg)">{description}</p>
        </div>
      )}
      {card?.toolbar && <div style={{ height: TABLE_TOOLBAR_PX }} />}
      {card && (
        <KeepReading
          rowHeight={height ?? card.rowHeight}
          atMount={atMount}
          scroller={card.scroller}
        >
          <div style={{ height: scrollerMaxHeightPx(height ?? card.rowHeight) }}>{probe}</div>
        </KeepReading>
      )}
    </div>
  );
  if (!card?.notes) return box;
  return (
    <>
      {box}
      {/* Only their room: nobody sees or hears them before the card is there. */}
      <div aria-hidden="true" className="ds:invisible">
        {card.notes}
      </div>
    </>
  );
}

export function Cell({
  holdKey,
  n,
  title,
  near,
  onSeen,
  whole,
  keepTogether,
  card,
  children,
}: {
  holdKey: string;
  n: number;
  title: string;
  /** A replica at most a row away has been in view. */
  near: boolean;
  onSeen: (n: number) => void;
  /** Mounted whether seen or not. */
  whole: boolean;
  keepTogether: boolean;
  /** The replica's card where its height is known before mounting; else a fixed placeholder. */
  card: ReplicaCard | undefined;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const observes = useSyncExternalStore(never, canObserve, () => false);
  const hidden = useSyncExternalStore(onVisibility, isHidden, () => false);
  const [seen, setSeen] = useState(!observes);
  // Fewer columns later must not take a mounted replica away.
  const [kept, setKept] = useState(false);
  if (near && !kept) setKept(true);
  // Ready waits for the first answer of the observer: a visible replica must register first.
  const [answered, setAnswered] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (seen || !element || !canObserve()) return;
    const observer = new IntersectionObserver((entries) => {
      setAnswered(true);
      if (!entries.some((e) => e.isIntersecting)) return;
      setSeen(true);
      onSeen(n);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen, n, onSeen]);
  const mounted = seen || near || kept || whole;
  useReadinessHold(holdKey, !mounted && !answered && !hidden);
  return (
    <div
      ref={ref}
      data-ds-replica={n}
      {...(keepTogether ? { [ATTR.break]: "avoid" } : {})}
      style={{ minWidth: 0 }}
    >
      {mounted ? children : <Placeholder title={title} card={card} />}
    </div>
  );
}
