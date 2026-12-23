/**
 * The claims of an insight in the Renderer (m6.md 3.3). `checkClaims` of the schema package does the
 * comparison; this module only gives it the rows a `url` dataset got from another block's fetch,
 * sends the diagnostics the parser could not, and draws the badge (`showClaimWarnings`, screen only).
 * It never starts a fetch.
 *
 * Only an insight that is drawn is checked here: the parser already covers the inline claims of the
 * whole document.
 */
import {
  checkClaims,
  type BlockNode,
  type Claim,
  type Diagnostic,
  type DiagnosticPath,
  type ParsedDocument,
  type ReviewStatus,
} from "@8sk-tty/distill-schema";
import { useContext, useEffect, useId, useState, type ReactNode } from "react";
import { useFetchedRows } from "../../data/index.tsx";
import type { RenderContextValue } from "../../internal/contracts.ts";
import { RenderContext } from "../../renderer/context.ts";
import type { RendererDiagnostic, Row, Target } from "../../types.ts";
import { Badge, Bdi } from "../../ui/index.tsx";

type Rows = Readonly<Record<string, readonly Row[]>>;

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
    return entry?.status === "ok" && entry.dataset.type === "url";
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
  return (
    <FetchedRows ids={rest} rows={fetched ? { ...rows, [id]: fetched } : rows}>
      {children}
    </FetchedRows>
  );
}

/** The path of the block in the document, written as `checkClaims` writes it. */
function findPath(node: BlockNode, blockId: string, path: DiagnosticPath): DiagnosticPath | null {
  if (node.status !== "ok") return null;
  if (node.block.id === blockId) return path;
  for (const [i, child] of node.children.entries()) {
    const found = findPath(child, blockId, [...path, "children", i]);
    if (found) return found;
  }
  return null;
}

const keyOf = (diagnostic: Diagnostic) => `${diagnostic.code}:${diagnostic.path.join(".")}`;

interface Mismatch {
  claim: Claim;
  name: string;
  value: string;
  actual: string;
}

function describe(context: RenderContextValue, claim: Claim, rows: Rows): Mismatch | null {
  const entry = context.document.datasets[claim.dataset];
  if (entry?.status !== "ok" || entry.dataset.type === "ref") return null;
  const { dataset } = entry;
  const all = dataset.type === "inline" ? dataset.rows : rows[claim.dataset];
  const where = Object.entries(claim.where);
  // A mismatch has exactly one row that fits; this only reads its cell.
  const row = all?.find((r) =>
    where.every(([column, v]) => (Object.hasOwn(r, column) ? r[column] : null) === v),
  );
  const field = dataset.columns.find((c) => c.key === claim.field);
  if (!row || !field) return null;
  const { formatters } = context;
  const conditions = where.map(([key, v]) => {
    const column = dataset.columns.find((c) => c.key === key);
    return column ? `${column.label} = ${formatters.cell(v, column)}` : key;
  });
  return {
    claim,
    name: claim.text ?? `${field.label} (${conditions.join(", ")})`,
    value: formatters.cell(claim.value, field),
    actual: formatters.cell(row[claim.field], field),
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

/**
 * The badge and its detail, a tooltip: shown on focus and on pointer, dismissed by Escape, and the
 * pointer can move into it. It hangs from a line of no height on the card's top edge, so that it changes
 * no height (the slides measure the block) and covers none of the card. The detail is as wide as that
 * line at most, so a narrow block keeps it on the page. A slide clips its content, so there the badge sits
 * inside the card's edge and the detail is wider, to stay within the card.
 */
function ClaimBadge({
  context,
  mismatches,
}: {
  context: RenderContextValue;
  mismatches: readonly Mismatch[];
}) {
  const detailId = useId();
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const open = (focused || hovered) && !dismissed;
  // The edit buttons of the block sit at the same corner (edit/edit-actions.tsx).
  const editable = context.editable && context.onBlockEdit !== undefined && !context.presenting;
  const slides = context.mode === "slides";
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- the pointer reveals the detail; the keyboard does it through the button
    <div
      data-distill-claim-badge=""
      className="ds:relative ds:z-10 ds:h-0"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => {
        setHovered(false);
        setDismissed(false);
      }}
    >
      <span
        className={`ds:absolute ${slides ? "ds:top-0" : "ds:-top-3"} ${editable ? "ds:inset-e-32" : "ds:inset-e-3"}`}
      >
        <button
          type="button"
          aria-describedby={detailId}
          // On a slide the ring is drawn inside: the slide would clip one around the badge.
          className={`ds:flex ds:min-h-6 ds:cursor-help ds:items-center ds:rounded-full ds:border-0 ds:bg-(--ds-card) ds:p-0 ds:[font:inherit] ds:focus-visible:outline-2 ds:focus-visible:outline-(color:--ds-ring) ${slides ? "ds:focus-visible:-outline-offset-2" : "ds:focus-visible:outline-offset-2"}`}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setDismissed(false);
          }}
          // Safari does not focus a button that is clicked or tapped.
          onClick={(event) => {
            setDismissed(false);
            event.currentTarget.focus();
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !open) return;
            event.stopPropagation();
            setDismissed(true);
          }}
        >
          <Badge tone="negative">{context.messages.claimWarning}</Badge>
        </button>
      </span>
      <div
        role="tooltip"
        id={detailId}
        hidden={!open}
        className={`ds:absolute ds:inset-e-0 ${slides ? "ds:top-6 ds:w-96" : "ds:top-3 ds:w-64"} ds:max-w-full ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:p-2 ds:text-sm ds:text-(color:--ds-card-fg) ds:wrap-anywhere`}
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
  const { document, report, showClaimWarnings } = context;
  // This insight alone, as it is shown now.
  const own: ParsedDocument = {
    ...document,
    root: {
      status: "ok",
      path: "root",
      children: [],
      block: { id: blockId, type: "insight", props: { summary: "", claims, reviewStatus } },
    } as unknown as BlockNode,
  };
  const found = checkClaims(own, rows).map((d) => ({
    ...d,
    path: [...path, ...d.path.slice(1)],
  }));
  useEffect(() => {
    if (found.length === 0) return;
    // What the parser already reported: everything it can tell without fetched rows.
    const known = new Set(checkClaims(document).map(keyOf));
    for (const diagnostic of found)
      if (!known.has(keyOf(diagnostic))) report(diagnostic as RendererDiagnostic);
  });
  if (!showClaimWarnings || target !== "screen") return null;
  const mismatches = found.flatMap((d) => {
    const claim = d.code === "claim_mismatch" ? claims[Number(d.path.at(-1))] : undefined;
    const mismatch = claim && describe(context, claim, rows);
    return mismatch ? [mismatch] : [];
  });
  return mismatches.length === 0 ? null : <ClaimBadge context={context} mismatches={mismatches} />;
}

/** Nothing for an insight drawn outside a renderer: it has no data to compare with. */
export function Claims(props: ClaimsProps): ReactNode {
  const context = useContext(RenderContext);
  if (!context) return null;
  const path = findPath(context.document.root, props.blockId, ["root"]);
  if (!path) return null;
  return (
    <FetchedRows ids={urlDatasets(context.document, props.claims)} rows={{}}>
      {(rows) => <Checked {...props} context={context} path={path} rows={rows} />}
    </FetchedRows>
  );
}
