/**
 * The claims of an insight in the Renderer (m6.md 3.3). `checkClaims` of the schema package does the
 * comparison; this module only gives it the rows a `url` or `paging: "none"` dataset got from another block's fetch,
 * sends the diagnostics the parser could not, and draws the badge (`showClaimWarnings`, screen only),
 * for which the block keeps room (`claimRoom`, styles/index.css: on wide screens and slides at the end of
 * the first line, a header from the `blockHeader` slot keeping it as a column; on narrow and medium screens a
 * row at the top of the card). It never starts a fetch.
 *
 * Only an insight that is drawn is checked here: the parser already covers the inline claims of the
 * whole document.
 */
import {
  checkClaimsWith,
  holdsAllRows,
  matchOf,
  type RowIndex,
} from "@8sk-tty/distill-schema/internal";
import {
  type BlockNode,
  type Claim,
  type Diagnostic,
  type DiagnosticPath,
  type ParsedDocument,
  type ReviewStatus,
} from "@8sk-tty/distill-schema";
import {
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { useFetchedRows } from "../../data/index.tsx";
import type { RenderContextValue } from "../../internal/contracts.ts";
import { composingKey } from "../../internal/composing.ts";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";
import { RenderContext } from "../../renderer/context.ts";
import { nodePathToDiagnosticPath } from "../../renderer/diagnostics.ts";
import { wholeTree } from "../../slides/plan/shown.ts";
import { scopeOf } from "../../slides/ui/focus-scope.ts";
import type { RendererDiagnostic, Row, Target } from "../../types.ts";
import { Badge, Bdi } from "../../ui/index.tsx";

type Rows = Readonly<Record<string, readonly Row[]>>;

const NO_ROWS: Rows = {};

interface ClaimsProps {
  blockId: string;
  claims: readonly Claim[];
  /** What the block shows now: a text edited on screen is not compared, a restored one is again. */
  reviewStatus: ReviewStatus | undefined;
  target: Target;
}

/** The `url` datasets the claims read. */
function urlDatasets(document: ParsedDocument, claims: readonly Claim[]): string[] {
  const ids = new Set(claims.map((claim) => claim.dataset));
  return [...ids].filter((id) => {
    const entry = Object.hasOwn(document.datasets, id) ? document.datasets[id] : undefined;
    if (entry?.status !== "ok") return false;
    return entry.dataset.type !== "inline" && holdsAllRows(entry.dataset);
  });
}

/** One component per dataset, because a hook cannot be called in a loop. */
function FetchedRows({
  ids,
  rows,
  children,
}: {
  ids: readonly string[];
  rows: Rows;
  children: (rows: Rows) => ReactNode;
}): ReactNode {
  const [id, ...rest] = ids;
  if (id === undefined) return children(rows);
  return (
    <FetchedRowsOf id={id} rest={rest} rows={rows}>
      {children}
    </FetchedRowsOf>
  );
}

function FetchedRowsOf({
  id,
  rest,
  rows,
  children,
}: {
  id: string;
  rest: readonly string[];
  rows: Rows;
  children: (rows: Rows) => ReactNode;
}) {
  const fetched = useFetchedRows(id);
  // The same object for the same rows: the comparison is made again only when they change.
  const next = useMemo(() => (fetched ? { ...rows, [id]: fetched } : rows), [rows, id, fetched]);
  return (
    <FetchedRows ids={rest} rows={next}>
      {children}
    </FetchedRows>
  );
}

/**
 * The path of the block, as `checkClaims` writes it. From the node's own `path`, not from child indexes:
 * the tree on a slide lacks the blocks `when` hides (slides/plan/shown.ts).
 */
function findPath(node: BlockNode, blockId: string): DiagnosticPath | null {
  if (node.status !== "ok") return null;
  if (node.block.id === blockId) return nodePathToDiagnosticPath(node.path);
  for (const child of node.children) {
    const found = findPath(child, blockId);
    if (found) return found;
  }
  return null;
}

const keyOf = (diagnostic: Diagnostic) => `${diagnostic.code}:${diagnostic.path.join(".")}`;

const indexes = new WeakMap<ParsedDocument, RowIndex>();

/** What was read of the rows, for every insight of one document: each column is read once. */
function indexOf(document: ParsedDocument): RowIndex {
  let index = indexes.get(document);
  if (!index) indexes.set(document, (index = new WeakMap()));
  return index;
}

const reportedByParser = new WeakMap<ParsedDocument, ReadonlySet<string>>();

/** What the parser already reported: everything it can tell without fetched rows, of the whole tree. */
function parserKeys(document: ParsedDocument): ReadonlySet<string> {
  let keys = reportedByParser.get(document);
  if (!keys) {
    const whole = { ...document, root: wholeTree(document.root) };
    reportedByParser.set(
      document,
      (keys = new Set(checkClaimsWith(indexOf(document), whole).map(keyOf))),
    );
  }
  return keys;
}

interface Mismatch {
  claim: Claim;
  name: string;
  value: string;
  actual: string;
}

function describe(
  document: ParsedDocument,
  formatters: RenderContextValue["formatters"],
  claim: Claim,
  rows: Rows,
): Mismatch | null {
  const entry = document.datasets[claim.dataset];
  if (entry?.status !== "ok" || !holdsAllRows(entry.dataset)) return null;
  const { dataset } = entry;
  const all = dataset.type === "inline" ? dataset.rows : rows[claim.dataset];
  const where = Object.entries(claim.where);
  // A mismatch has exactly one row that fits; this only reads its cell.
  const row = all && matchOf(indexOf(document), all, where)?.row;
  const field = dataset.columns.find((c) => c.key === claim.field);
  if (!row || !field) return null;
  let value = formatters.cell(claim.value, field);
  let actual = formatters.cell(row[claim.field], field);
  // The format can round the difference away: then the numbers as they are.
  if (value === actual) [value, actual] = [String(claim.value), String(row[claim.field])];
  const conditions = where.map(([key, v]) => {
    const column = dataset.columns.find((c) => c.key === key);
    return column ? `${column.label} = ${formatters.cell(v, column)}` : key;
  });
  return {
    claim,
    name: claim.text ?? `${field.label} (${conditions.join(", ")})`,
    value,
    actual,
  };
}

/** The message with its placeholders filled in one pass: a document string is never read again. */
function Detail({ template, mismatch }: { template: string; mismatch: Mismatch }) {
  const parts: Record<string, string> = {
    "{claim}": mismatch.name,
    "{value}": mismatch.value,
    "{actual}": mismatch.actual,
  };
  return template
    .split(/(\{claim\}|\{value\}|\{actual\})/)
    .map((part, i) => (Object.hasOwn(parts, part) ? <Bdi key={i}>{parts[part]}</Bdi> : part));
}

/** The detail's greatest height, in px (`ds:max-h-64`). */
const TALLEST = 256;
/** How far one arrow key scrolls the detail, in px. */
const SCROLL_STEP = 40;
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

/** Editable blocks have their edit buttons at the same corner (edit/edit-actions.tsx). */
const hasEditButtons = (context: RenderContextValue) =>
  context.editable && context.onBlockEdit !== undefined;

/**
 * Where the detail of a badge on a slide goes, in slide px: below the badge, or above it when there is
 * too little room below, and no taller than the room inside every box that clips it, up to the slide.
 */
function placeOnSlide(anchor: HTMLElement, detail: HTMLElement, offset: number) {
  const slide = anchor.closest<HTMLElement>("[data-distill-slide]");
  const view = anchor.ownerDocument.defaultView;
  if (!slide || !view || !slide.offsetHeight) return undefined;
  const scale = slide.getBoundingClientRect().height / slide.offsetHeight;
  if (!scale) return undefined;
  let top = -Infinity;
  let bottom = Infinity;
  for (let box = anchor.parentElement; box; box = box.parentElement) {
    if (view.getComputedStyle(box).overflowY !== "visible") {
      const rect = box.getBoundingClientRect();
      top = Math.max(top, rect.top);
      bottom = Math.min(bottom, rect.bottom);
    }
    if (box === slide) break;
  }
  const at = anchor.getBoundingClientRect().top;
  const below = (bottom - at) / scale - offset - 4;
  const above = (at - top) / scale - 4;
  const flip = below < Math.min(detail.scrollHeight + 2, TALLEST) && above > below;
  return { above: flip, height: Math.min(TALLEST, flip ? above : below) };
}

/**
 * The badge and its detail, a tooltip: shown on focus and on pointer, and the pointer can move into it.
 * Escape dismisses it until the next focus, pointer or click; while it is open that key press is the
 * detail's alone (no edit form, menu or slide gets it), and it is above the blocks, edit buttons and
 * sticky table headers around it. ArrowUp and ArrowDown on the badge scroll a long one, and Tab moves into it. The badge hangs from a line of no
 * height on the card's top edge, inside the card (a clipping host or a slide would cut it outside), so it
 * changes no height; on wide screens and slides the first line of the block keeps room for it (`claimRoom`). The detail is as wide as
 * that line at most, so a narrow block keeps it on the page. On an editable block it opens below the edit
 * buttons, with a strip under the badge for the pointer to cross.
 * On narrow and medium screens the badge is 44x44 and has a row of its own at the top of the card, at the
 * card's edge, and the edit buttons are above the card. That row comes with `claimRoom`, not with the badge
 * (styles/index.css).
 */
function ClaimBadge({
  context,
  mismatches,
}: {
  context: RenderContextValue;
  mismatches: readonly Mismatch[];
}) {
  const detailId = useId();
  const anchorRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [place, setPlace] = useState<{ above: boolean; height: number }>();
  const open = (focused || hovered) && !dismissed;
  // A presentation has no edit buttons.
  const editable = hasEditButtons(context) && !context.presenting;
  const slides = context.mode === "slides";
  const above = place?.above === true;

  // Also for a detail the pointer opened, with the focus elsewhere. Capture on the window, and stopped: it
  // runs before the listeners an edit form or menu puts on the document, in whatever order they were added,
  // and nothing below (React's own handlers either) gets the key. The default is prevented too:
  // the slide keys leave a prevented key alone (slides/ui/keys.ts), so Escape does not end the presentation.
  // The box of a cut table cell (ui/full-text.ts) listens on the window too, where stopping does not reach:
  // whichever of the two heard the key first prevented it, and the other leaves it alone.
  useEffect(() => {
    const view = anchorRef.current?.ownerDocument.defaultView;
    if (!open || !view) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || composingKey(event) || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      // A hidden detail cannot keep the focus. The scope: in a shadow root the window sees only the host.
      const detail = detailRef.current;
      if (detail?.contains(scopeOf(detail).activeElement)) buttonRef.current?.focus();
      setDismissed(true);
    };
    view.addEventListener("keydown", onKeyDown, true);
    return () => view.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  useIsomorphicLayoutEffect(() => {
    const anchor = anchorRef.current;
    const detail = detailRef.current;
    if (!open || !slides || !anchor || !detail) return;
    setPlace(placeOnSlide(anchor, detail, editable ? 52 : 24));
  }, [open, slides, editable, context.presenting, mismatches]);

  // A box that scrolls must take the focus (axe scrollable-region-focusable).
  useIsomorphicLayoutEffect(() => {
    const box = detailRef.current;
    if (open && box) setScrolls(box.scrollHeight > box.clientHeight);
  }, [open, place, mismatches]);

  const scroll = (event: ReactKeyboardEvent) => {
    const box = detailRef.current;
    const step =
      event.key === "ArrowDown" ? SCROLL_STEP : event.key === "ArrowUp" ? -SCROLL_STEP : 0;
    if (!open || !box || step === 0) return;
    const rest = step > 0 ? box.scrollHeight - box.clientHeight - box.scrollTop : box.scrollTop;
    if (rest < 1) return;
    event.preventDefault();
    box.scrollTop += step;
  };

  const top = editable ? "ds:top-13" : "ds:top-6";
  const style: CSSProperties | undefined =
    slides && place
      ? { maxHeight: place.height, ...(place.above ? { top: "auto", bottom: 0 } : {}) }
      : undefined;
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- the pointer reveals the detail; the keyboard does it through the button
    <div
      ref={anchorRef}
      data-distill-claim-badge=""
      className={`ds:relative ${open ? "ds:z-30" : "ds:z-10"} ds:h-0`}
      onPointerEnter={() => {
        setHovered(true);
        setDismissed(false);
      }}
      onPointerLeave={() => setHovered(false)}
      // The badge and its detail are one: the focus may move between them.
      onFocus={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        setFocused(true);
        setDismissed(false);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <span className={`ds:absolute ds:top-0 ${editable ? "ds:inset-e-32" : "ds:inset-e-3"}`}>
        <button
          ref={buttonRef}
          type="button"
          aria-describedby={detailId}
          // The ring is drawn inside: a clipping box would cut one around the badge.
          className="ds:flex ds:min-h-6 ds:cursor-help ds:items-center ds:rounded-full ds:border-0 ds:bg-(--ds-card) ds:p-0 ds:[font:inherit] ds:focus-visible:outline-2 ds:focus-visible:-outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)"
          // Safari does not focus a button that is clicked or tapped.
          onClick={(event) => {
            setDismissed(false);
            event.currentTarget.focus();
          }}
          onKeyDown={scroll}
        >
          <Badge tone="negative">{context.messages.claimWarning}</Badge>
        </button>
        {open && editable && !above && (
          <span
            aria-hidden="true"
            className="ds:absolute ds:inset-s-0 ds:inset-e-0 ds:top-full ds:h-7"
          />
        )}
      </span>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- it only keeps its scroll keys */}
      <div
        ref={detailRef}
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the keyboard must be able to scroll it
        tabIndex={scrolls ? 0 : undefined}
        // The keys that scroll it must not move a slide.
        onKeyDown={(event) => {
          if (SCROLL_KEYS.has(event.key)) event.stopPropagation();
        }}
        role="tooltip"
        id={detailId}
        hidden={!open}
        className={`ds:absolute ds:inset-e-0 ${top} ${slides ? "ds:w-96" : "ds:w-64"} ds:max-h-64 ds:max-w-full ds:overflow-y-auto ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:p-2 ds:text-sm ds:text-(color:--ds-card-fg) ds:wrap-anywhere`}
        style={style}
      >
        {mismatches.map((mismatch, i) => (
          <p key={i} className="ds:m-0">
            <Detail template={context.messages.claimDetail} mismatch={mismatch} />
          </p>
        ))}
      </div>
    </div>
  );
}

function Checked({
  context,
  path,
  rows,
  blockId,
  claims,
  reviewStatus,
  target,
}: ClaimsProps & { context: RenderContextValue; path: DiagnosticPath; rows: Rows }) {
  const { document, formatters, report, showClaimWarnings } = context;
  // This insight alone, as it is shown now. The path is compared by value: it is the document's.
  const found = useMemo(() => {
    const own: ParsedDocument = {
      ...document,
      root: {
        status: "ok",
        path: "root",
        children: [],
        block: { id: blockId, type: "insight", props: { summary: "", claims, reviewStatus } },
      } as unknown as BlockNode,
    };
    return checkClaimsWith(indexOf(document), own, rows).map((d) => ({
      ...d,
      path: [...path, ...d.path.slice(1)],
    }));
  }, [document, path, rows, blockId, claims, reviewStatus]);
  useEffect(() => {
    if (found.length === 0) return;
    const known = parserKeys(document);
    for (const diagnostic of found)
      if (!known.has(keyOf(diagnostic))) report(diagnostic as RendererDiagnostic);
  }, [found, document, report]);
  const shown = showClaimWarnings === true && target === "screen";
  const mismatches = useMemo(
    () =>
      found.flatMap((d) => {
        if (!shown || d.code !== "claim_mismatch") return [];
        const claim = claims[Number(d.path.at(-1))];
        const mismatch = claim && describe(document, formatters, claim, rows);
        return mismatch ? [mismatch] : [];
      }),
    [found, shown, claims, document, formatters, rows],
  );
  return mismatches.length === 0 ? null : <ClaimBadge context={context} mismatches={mismatches} />;
}

/**
 * What the block's wrapper needs so that it keeps room for the badge (styles/index.css).
 * The room is there for every insight whose claims are shown as compared, whatever the result: a `url`
 * or `paging: "none"` claim is compared after the slides have measured the block. On slides `onBlockEdit` alone asks for the
 * room beside the edit buttons: the measuring stage is never `editable` (slides/measure.tsx), and it must
 * measure the room the slide draws.
 */
export function useClaimRoom({
  claims,
  reviewStatus,
  target,
}: Pick<ClaimsProps, "reviewStatus" | "target"> & { claims: readonly Claim[] | undefined }) {
  const context = useContext(RenderContext);
  if (!context?.showClaimWarnings || target !== "screen") return undefined;
  if (!claims?.length || reviewStatus === "edited") return undefined;
  const label = context.messages.claimWarning.replace(/["\\\n]/g, " ");
  const beside =
    context.mode === "slides" ? context.onBlockEdit !== undefined : hasEditButtons(context);
  return {
    "data-distill-claim-room": beside ? "editable" : "",
    style: { "--ds-claim-room": `"${label}"` } as CSSProperties,
  };
}

/** Nothing for an insight drawn outside a renderer: it has no data to compare with. */
export function Claims(props: ClaimsProps): ReactNode {
  const context = useContext(RenderContext);
  const root = context?.document.root;
  const path = useMemo(() => (root ? findPath(root, props.blockId) : null), [root, props.blockId]);
  if (!context || !path) return null;
  return (
    <FetchedRows ids={urlDatasets(context.document, props.claims)} rows={NO_ROWS}>
      {(rows) => <Checked {...props} context={context} path={path} rows={rows} />}
    </FetchedRows>
  );
}
