// Re-chunking of a `paging: "cursor"` source (m10-rc2.md 3.2). A "response" is what one call of the
// cursor resolver returned (any number of rows); a "page" is the store's REF_PAGE_SIZE (100) rows.
// One pager serves one store group (or one CSV export) and is dropped with it. It owns the real
// cursors, their checks and a record of every response (cursor, first row, row count), and it gives
// page N on request:
//   - responses are read from the start, in order, until the page is full (or the rows of it that are
//     needed are there) or `nextCursor` is null;
//   - the rows kept are those of the response read last and, before it, the latest ones up to 10,000
//     rows together (so at most 10,000 + that response, and what a waiting page needs). A response that
//     is exactly one page is not kept once handed out: reading it again costs the same one call;
//   - a released response is asked again with its remembered cursor;
//   - there is one call at a time. Pages waiting for one response share it, and its signal is
//     aborted only when no page waits any more.
// No React, no store types: the store hands in the call and hears about every response taken (a changed
// tail included), and each failure comes with the call that failed.
import { MAX_CURSOR_LENGTH } from "../internal/constants.ts";
import type { Row } from "../types.ts";

export const CURSOR_PAGE_SIZE = 100;
/** The most rows one response may hold. */
const MAX_RESPONSE_ROWS = 10_000;
/** The most rows of responses kept to be read again, besides the response read last. */
const HELD_ROWS = 10_000;
/** This many empty responses in a row stop the reading (a resolver that never ends). */
const MAX_EMPTY_RUN = 100;

/** A `nextCursor` that is refused: it stops the reading (`cursor_invalid` / `cursor_repeated`). */
export class CursorError extends Error {
  constructor(
    readonly code: "cursor_invalid" | "cursor_repeated",
    message: string,
  ) {
    super(message);
    this.name = "CursorError";
  }
}

/**
 * A response read again holds another number of rows while others follow it, so rows would repeat
 * or be skipped. The pager stays usable for what it holds; asking for this page again needs a new one.
 */
export class CursorChangedError extends Error {
  constructor(was: number, is: number) {
    super(
      `The cursor resolver returned ${is} rows where it returned ${was} before; reading starts again from the first row on retry`,
    );
    this.name = "CursorChangedError";
  }
}

/** Whether rows follow a page: "unknown" when only another call can tell. */
export type More = boolean | "unknown";

export interface CursorPage {
  /** REF_PAGE_SIZE rows, fewer only when the data ends in this page. */
  rows: Row[];
  more: More;
}

export interface CursorPagerConfig {
  /** One call of the resolver. */
  call: (cursor: string | undefined, signal: AbortSignal) => unknown;
  /**
   * A response was taken (`rows`, `end` and `total` say what it holds). `changedFrom`: the last response
   * changed, and the pages from there on are to be read again.
   */
  onRead?: (changedFrom: number | undefined) => void;
  heldRows?: number | undefined;
}

interface ResponseRecord {
  cursor: string | undefined;
  start: number;
  count: number;
  next: string | null;
}

interface Waiter {
  /** The rows [from, to) it needs; a `hasMore` question needs the rows from `from` on. */
  from: number;
  to: number;
  /** A `hasMore` question: it only ever extends the chain. */
  question: boolean;
  /** Delivers and returns true once what is held answers it. */
  serve: () => boolean;
  /** `call` stands for the call that failed: waiters of one call get the same one. */
  fail: (error: unknown, call: object) => void;
}

interface Flight {
  /** The record asked again, or `records.length` for the next one. */
  index: number;
  controller: AbortController;
}

export class CursorPager {
  private readonly records: ResponseRecord[] = [];
  /** Rows kept, by record index, the oldest first. */
  private readonly held = new Map<number, Row[]>();
  private readonly seen = new Set<string>();
  private readonly waiters = new Set<Waiter>();
  private flight: Flight | undefined;
  private announced: number | undefined;
  private emptyRun = 0;
  /** The rows of the highest page handed out end here. */
  private handedOut = 0;

  constructor(private readonly config: CursorPagerConfig) {}

  /** The rows read so far (the released ones included). */
  get rows(): number {
    const last = this.records.at(-1);
    return last ? last.start + last.count : 0;
  }

  /** The row count, once a response said `nextCursor: null`. */
  get end(): number | undefined {
    return this.records.at(-1)?.next === null ? this.rows : undefined;
  }

  /** The `total` the latest response announced (an invalid one is ignored). */
  get total(): number | undefined {
    return this.announced;
  }

  /** Forgets every waiting page and aborts the call: for a pager that is dropped. */
  dispose(): void {
    this.waiters.clear();
    this.flight?.controller.abort();
    this.flight = undefined;
  }

  /**
   * The page number `page`, or its first `limit` rows: nothing past them is asked for. `done` or `fail`
   * is called once, later; neither after an abort.
   */
  read(
    page: number,
    signal: AbortSignal,
    done: (result: CursorPage) => void,
    fail: (error: unknown, call: object) => void,
    limit: number = CURSOR_PAGE_SIZE,
  ): void {
    const from = page * CURSOR_PAGE_SIZE;
    const to = from + Math.max(1, Math.min(limit, CURSOR_PAGE_SIZE));
    this.wait(signal, {
      from,
      to,
      question: false,
      serve: () => {
        if (this.missing(from, to) !== undefined) return false;
        const result = this.slice(from, to);
        this.handedOut = Math.max(this.handedOut, from + result.rows.length);
        done(result);
        return true;
      },
      fail,
    });
  }

  /** Whether a row follows the first `count`. Reads on until that is known. */
  hasMore(
    count: number,
    signal: AbortSignal,
    done: (more: boolean) => void,
    fail: (error: unknown, call: object) => void,
  ): void {
    this.wait(signal, {
      from: count,
      to: count + 1,
      question: true,
      serve: () => {
        const more = this.moreAfter(count);
        if (more === "unknown") return false;
        done(more);
        return true;
      },
      fail,
    });
  }

  private wait(signal: AbortSignal, waiter: Waiter): void {
    if (signal.aborted) return;
    this.waiters.add(waiter);
    signal.addEventListener(
      "abort",
      () => {
        if (!this.waiters.delete(waiter)) return;
        const flight = this.flight;
        if (flight && !this.wantsAny(flight.index)) {
          this.flight = undefined; // a resolver may ignore its signal: do not wait for it
          flight.controller.abort();
          // Later: several pages may be leaving at once, and their calls must not be made.
          queueMicrotask(() => this.drive());
        }
      },
      { once: true },
    );
    this.drive();
    // What is held answers without a call, but never from inside the request.
    queueMicrotask(() => this.flush());
  }

  private flush(): void {
    for (const waiter of this.waiters) {
      if (this.waiters.has(waiter) && waiter.serve()) this.waiters.delete(waiter);
    }
    this.trim();
    this.drive();
  }

  /** The response to read next for rows [from, to): undefined when they are all held (or past the end). */
  private missing(from: number, to: number): number | undefined {
    for (let i = 0; i < this.records.length; i++) {
      const r = this.records[i] as ResponseRecord;
      if (r.start + r.count <= from || r.start >= to || r.count === 0) continue;
      if (!this.held.has(i)) return i;
    }
    const last = this.records.at(-1);
    if (!last) return 0;
    return last.next !== null && last.start + last.count < to ? this.records.length : undefined;
  }

  /** What the waiter still has to read: a `hasMore` question only ever extends the chain. */
  private needed(waiter: Waiter): number | undefined {
    if (!waiter.question) return this.missing(waiter.from, waiter.to);
    return this.moreAfter(waiter.from) === "unknown" ? this.records.length : undefined;
  }

  private wants(waiter: Waiter, index: number): boolean {
    const r = this.records[index];
    if (r) return r.start < waiter.to && r.start + r.count > waiter.from && !this.held.has(index);
    const last = this.records.at(-1);
    return !last || last.start + last.count < waiter.to;
  }

  private wantsAny(index: number): boolean {
    for (const waiter of this.waiters) if (this.wants(waiter, index)) return true;
    return false;
  }

  private drive(): void {
    if (this.flight) return;
    for (const waiter of this.waiters) {
      const index = this.needed(waiter);
      if (index !== undefined) {
        this.fetch(index);
        return;
      }
    }
  }

  private fetch(index: number): void {
    const flight: Flight = { index, controller: new AbortController() };
    this.flight = flight;
    const record = this.records[index];
    const cursor = record ? record.cursor : (this.records.at(-1)?.next ?? undefined);
    let promise: Promise<unknown>;
    try {
      promise = Promise.resolve(this.config.call(cursor, flight.controller.signal));
    } catch (error) {
      promise = Promise.reject(error);
    }
    promise.then(
      (result) => {
        if (this.flight !== flight) return; // aborted
        // Who waits for it, asked before the records change (an empty response holds no row).
        const waiting = this.waiting(index);
        const error = this.accept(index, cursor, result);
        if (error === undefined) {
          this.flight = undefined;
          this.flush();
        } else this.reject(waiting, error, flight);
      },
      (error) => {
        if (this.flight === flight) this.reject(this.waiting(index), error, flight);
      },
    );
  }

  private waiting(index: number): Waiter[] {
    return [...this.waiters].filter((w) => this.wants(w, index));
  }

  /** A call failed: every page that waited for it fails, the others go on. */
  private reject(failed: Waiter[], error: unknown, call: object): void {
    for (const w of failed) this.waiters.delete(w);
    this.flight = undefined;
    for (const w of failed) w.fail(error, call);
    this.flush();
  }

  /** Takes one response into the records; returns what is wrong with it. */
  private accept(index: number, cursor: string | undefined, result: unknown): Error | undefined {
    const parsed = parseResponse(result);
    if (parsed instanceof Error) return parsed;
    const { rows, total } = parsed;
    const record = this.records[index];
    let changedFrom: number | undefined;
    if (record && index < this.records.length - 1) {
      // In the middle of the chain: the remembered cursor stays, whatever this one says.
      if (rows.length !== record.count) return new CursorChangedError(record.count, rows.length);
    } else if (!record || rows.length !== record.count || parsed.next !== record.next) {
      const next = this.judge(parsed.next, record?.next);
      if (next instanceof CursorError) return next;
      if (record) {
        if (record.next !== null) this.seen.delete(record.next);
        record.count = rows.length;
        record.next = next;
        this.handedOut = Math.min(this.handedOut, record.start);
        changedFrom = Math.floor(record.start / CURSOR_PAGE_SIZE);
      } else {
        const last = this.records.at(-1);
        this.records.push({
          cursor,
          start: last ? last.start + last.count : 0,
          count: rows.length,
          next,
        });
      }
      if (next !== null) this.seen.add(next);
    }
    if (total !== undefined) this.announced = total;
    this.held.delete(index);
    this.held.set(index, rows);
    this.config.onRead?.(changedFrom);
    if (!record) {
      this.emptyRun = rows.length === 0 ? this.emptyRun + 1 : 0;
      if (this.emptyRun >= MAX_EMPTY_RUN) {
        this.emptyRun = 0; // a retry reads on
        if (parsed.next !== null)
          return new Error(
            `The cursor resolver returned ${MAX_EMPTY_RUN} empty responses in a row; skip them inside the resolver`,
          );
      }
    }
    return undefined;
  }

  private judge(next: unknown, replaced: string | null | undefined): string | null | CursorError {
    if (next === null) return null;
    if (typeof next !== "string")
      return new CursorError("cursor_invalid", "The nextCursor is not a string");
    if (next.length > MAX_CURSOR_LENGTH)
      return new CursorError(
        "cursor_invalid",
        `The nextCursor is ${next.length} characters long (the limit is ${MAX_CURSOR_LENGTH})`,
      );
    if (next !== replaced && this.seen.has(next))
      return new CursorError(
        "cursor_repeated",
        "The resolver returned a cursor it returned before",
      );
    return next;
  }

  /** Whether a row follows the first `count`, as far as what was read tells. */
  moreAfter(count: number): More {
    const last = this.records.at(-1);
    if (!last) return "unknown";
    if (last.start + last.count > count) return true;
    if (last.next === null) return false;
    return this.announced !== undefined && this.announced > count ? true : "unknown";
  }

  private slice(from: number, to: number): CursorPage {
    const rows: Row[] = [];
    for (const [i, r] of this.records.entries()) {
      if (r.start + r.count <= from || r.start >= to || r.count === 0) continue;
      const own = this.held.get(i) as Row[];
      for (let j = Math.max(0, from - r.start); j < Math.min(r.count, to - r.start); j++)
        rows.push(own[j] as Row);
    }
    return { rows, more: this.moreAfter(to) };
  }

  /**
   * Releases rows: the responses that are one page and handed out, then the oldest ones over the budget.
   * The response read last is not counted and stays: else rows not asked for yet could fill the budget
   * and a response read again would be dropped after every page.
   */
  private trim(): void {
    const needed = (r: ResponseRecord): boolean => {
      for (const w of this.waiters) if (r.start < w.to && r.start + r.count > w.from) return true;
      return false;
    };
    let total = 0;
    for (const [i, rows] of this.held) {
      const r = this.records[i] as ResponseRecord;
      const onePage =
        r.start % CURSOR_PAGE_SIZE === 0 &&
        (r.count === CURSOR_PAGE_SIZE || (r.next === null && r.count < CURSOR_PAGE_SIZE));
      if (onePage && !needed(r) && r.start + r.count <= this.handedOut) this.held.delete(i);
      else total += rows.length;
    }
    const budget = this.config.heldRows ?? HELD_ROWS;
    const latest = [...this.held.keys()].at(-1); // `accept` puts a response read at the end
    if (latest !== undefined) total -= (this.held.get(latest) as Row[]).length;
    for (const [i, rows] of this.held) {
      if (total <= budget) break;
      if (i === latest || needed(this.records[i] as ResponseRecord)) continue;
      this.held.delete(i);
      total -= rows.length;
    }
  }
}

/** Ingestion of a response, once: `{ rows: object[], nextCursor, total? }` or an Error. */
function parseResponse(
  result: unknown,
): { rows: Row[]; next: unknown; total: number | undefined } | Error {
  if (result === null || typeof result !== "object")
    return new Error(
      "The cursor resolver returned no result object ({ rows, nextCursor } is required)",
    );
  const { rows, nextCursor, total } = result as {
    rows?: unknown;
    nextCursor?: unknown;
    total?: unknown;
  };
  if (!Array.isArray(rows)) return new Error("The cursor resolver result has no rows array");
  if (rows.length > MAX_RESPONSE_ROWS)
    return new Error(
      `The cursor resolver returned ${rows.length} rows in one response (the limit is ${MAX_RESPONSE_ROWS}); use paging: "none" with rowsResolvers for a source that returns everything at once`,
    );
  for (let i = 0; i < rows.length; i++) {
    const row: unknown = rows[i];
    if (row === null || typeof row !== "object" || Array.isArray(row))
      return new Error(
        `The cursor resolver result has an invalid row at index ${i} (a plain object is required)`,
      );
  }
  return {
    rows: rows.slice() as Row[],
    next: nextCursor,
    total:
      typeof total === "number" && Number.isFinite(total) && total >= 0
        ? Math.floor(total)
        : undefined,
  };
}
