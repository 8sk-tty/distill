/**
 * Readiness core (T1.3). React-free on purpose: the provider and the hook are thin wrappers,
 * and `bun test` drives this file with a manual clock and a manual "fonts + 2 frames" gate.
 *
 * Model
 * - A block registers once (`register`) and stays registered while it is mounted. A new
 *   generation does NOT clear the registry: it re-evaluates the live registrations. A block
 *   whose effect does not re-run (a chart still drawing, a table that settled long ago) must
 *   still be able to settle, or be carried over, in the new generation.
 * - Every registration has a unique id (keys may repeat) and an epoch. The epoch bumps when
 *   the block's `inputs` change or when it unregisters. A handle is bound to the epoch it was
 *   issued for; a handle whose epoch is gone (older epoch, unregistered block) is ignored.
 *   A generation change alone does not invalidate a handle: the block would never report
 *   again, and its output is still the same when the inputs are unchanged.
 * - `status` is the last settle of the CURRENT epoch. It survives generations (carry-over)
 *   and is cleared when the inputs change. The first status of an epoch wins.
 * - Ready for a generation = no registration pending, then "fonts + 2 frames", then the
 *   pending set is checked once more (a block that registered or changed while the gate was
 *   open delays ready). `errors` is computed from the statuses at that moment and frozen:
 *   later registrations, settles and input changes only affect the next generation.
 * - Timeout: when the timer fires, every registration still pending counts as one error and
 *   `onTimeout(keys)` is called; the generation then completes normally (fonts + 2 frames).
 *   The generation stays "expired": a block that registers or changes after that is re-checked
 *   once, after the commit's effects have run (a synchronous block settles in them), and if it
 *   is still unsettled it times out (a second `onTimeout` call, only on this path), so a block
 *   that never settles cannot keep the generation waiting for blocks. (The fonts + 2 frames gate
 *   itself has no bound: a contract-level question, not decided here.) The deadline is kept across `stop()` / `start()`. A late settle of a timed-out block is recorded (for carry-over)
 *   but never changes the result.
 * - Child trees (`join`): the page preview's copy of the document. A child is not a registration:
 *   the generation waits for it until it settles, but the timer never expires it (the child has
 *   a timeout of its own, which bounds the wait). The error keys it hands over are counted by
 *   later generations too, until it replaces them (`update`), reopens or leaves. With a child,
 *   `errors` is the union of this tree's failed keys and the children's: a block that fails in
 *   both counts once.
 * - A tree that is a child replaces its keys through `onErrorKeysChange` once its generation is
 *   finished: a block that recovers is dropped. A failed or timed-out block stays in them until
 *   it settles again without an error or unregisters.
 * - Holds (`hold`): a registration that stands for no block but for something the blocks need (the slides' plan, the
 *   code that draws charts). The blocks that wait for the same thing report it themselves, so the hold counts only
 *   when there are none (`standIn`): when the timer fires while one waits, the hold falls silent, neither pending nor
 *   an error. A hold that failed (`fail`) is not timed out: it has its last word once nothing else is pending, after
 *   the commit's effects have run, since the blocks it failed for show their fallbacks only in the commits that
 *   follow. Silent when a block stands in, one error and the callback otherwise.
 * - Nothing here is module-level state: the screen root and each print copy own a core. The print
 *   pipeline's copy does not join, so the root never sees it.
 */
import type { ReadyInfo, SettleStatus } from "../types.ts";
import type { ReadinessController, SettleHandle } from "../internal/contracts.ts";

/** Everything the core needs from the outside world; injected so tests control time. */
export interface ReadinessEnv {
  /** Milliseconds, any origin (deadlines are differences). */
  now(): number;
  /** Runs `fn` after the current synchronous work, i.e. after the commit's effects (a microtask). */
  defer(fn: () => void): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /**
   * Calls `done` once `document.fonts.ready` has resolved and two animation frames have
   * passed. Returns a cancel function (a promise cannot be cancelled; the returned function
   * makes `done` a no-op). Must never call `done` synchronously before returning.
   */
  afterPaint(done: () => void): () => void;
}

export interface ReadinessCoreOptions {
  env?: ReadinessEnv;
  /** Read at the start of every generation. */
  timeout(): number;
  /** `errorKeys`: the keys of the blocks of this tree that failed or timed out. */
  onReady(info: ReadyInfo, errorKeys: string[]): void;
  onTimeout(blockKeys: string[]): void;
  /**
   * The keys of the blocks that are failing now, whenever they differ from the ones last handed
   * over (by `onReady` or by this) while the generation is finished.
   */
  onErrorKeysChange?(errorKeys: string[]): void;
  /** Mirror of the root attributes: pending (`ready: false`) or finished (`ready: true`). */
  onStateChange(state: { ready: boolean; errors: number }): void;
}

/** Element-wise `Object.is` (same length, same values). */
export function sameInputs(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

/** Largest delay `setTimeout` accepts; above it the timer fires at once. */
export const MAX_TIMER_MS = 2_147_483_647;

/** `requestAnimationFrame` when it exists, a 16 ms timer otherwise (no handle to cancel). */
const raf = (fn: () => void): number | undefined => {
  if (typeof requestAnimationFrame === "function") return requestAnimationFrame(fn);
  globalThis.setTimeout(fn, 16);
  return undefined;
};

/** Real environment. `document` / `requestAnimationFrame` are read at call time (SSR safe). */
export const browserEnv: ReadinessEnv = {
  now: () => (typeof performance !== "undefined" ? performance.now() : Date.now()),
  defer: (fn) =>
    typeof queueMicrotask === "function" ? queueMicrotask(fn) : void Promise.resolve().then(fn),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
  afterPaint(done) {
    let cancelled = false;
    let frame: number | undefined;
    const fonts: Promise<unknown> =
      typeof document !== "undefined" && document.fonts?.ready
        ? document.fonts.ready.catch(() => undefined)
        : Promise.resolve();
    void fonts.then(() => {
      if (cancelled) return;
      frame = raf(() => {
        if (cancelled) return;
        frame = raf(() => {
          if (!cancelled) done();
        });
      });
    });
    return () => {
      cancelled = true;
      if (frame !== undefined && typeof cancelAnimationFrame === "function")
        cancelAnimationFrame(frame);
    };
  },
};

interface Entry {
  readonly id: number;
  readonly key: string;
  inputs: readonly unknown[];
  epoch: number;
  status: SettleStatus | undefined;
  /** Failed or timed out, and not settled without an error since (new inputs do not clear it). */
  failed: boolean;
  /** Set while a hold has failed: reports the failure when no block does. */
  alone: (() => void) | undefined;
}

type Phase = "waiting" | "painting" | "done";

interface Generation {
  readonly n: number;
  phase: Phase;
  timer: unknown;
  /** `env.now()` at which the timeout expires; kept across stop() / start(). */
  deadline: number;
  /** A deferred re-check is already scheduled. */
  recheck: boolean;
  cancelPaint: (() => void) | undefined;
  /** Registrations (id -> key) that settled with "error" in this generation (carried-over ones included). */
  errorIds: Map<number, string>;
  /** Registrations (id -> key) that were still pending when the timer fired (or later, once expired). */
  timedOut: Map<number, string>;
  /** Holds (ids) whose timeout or failure the blocks report. */
  silent: Set<number>;
  /** The failed holds' last word is already scheduled. */
  lastWord: boolean;
  /** The count `finish` reported; a child that changes later does not alter a finished generation. */
  result: number;
  /** The timer has fired: anything still pending is timed out immediately. */
  expired: boolean;
}

/** A live registration. Also usable as a plain `SettleHandle` bound to the CURRENT epoch. */
export interface Registration extends SettleHandle {
  readonly id: number;
  readonly key: string;
  readonly inputs: readonly unknown[];
  readonly status: SettleStatus | undefined;
  readonly epoch: number;
  /** Handle bound to the epoch that is current right now (a new object after every epoch bump). */
  readonly handle: SettleHandle;
  /** Declares the inputs of the latest commit. Changed inputs bump the epoch and reset the status. */
  update(inputs: readonly unknown[]): void;
}

/** A pending registration that stands for no block. */
export interface Hold {
  release(): void;
  /**
   * What it waits for cannot be had. `alone` runs, and one error counts, unless a block reports it. The returned
   * function takes the failure back (another attempt is running): the hold is pending again.
   */
  fail(alone: () => void): () => void;
}

/** A readiness tree inside this one, as its parent sees it. */
export interface ChildTree {
  /** The child is ready: the keys of its failed and timed-out blocks. */
  settle(errorKeys: Iterable<string>): void;
  /** The keys of a child that has settled changed. Does nothing for a child that is not ready. */
  update(errorKeys: Iterable<string>): void;
  /** The child is working again; its earlier errors are dropped. */
  reopen(): void;
  leave(): void;
}

export class ReadinessCore implements ReadinessController {
  /** Number of the current generation (0 before the first `start`). */
  generation = 0;

  private readonly env: ReadinessEnv;
  private readonly entries = new Map<number, Entry>();
  private nextId = 1;
  /** Per hold key, the blocks that wait for the same thing (`waiting`) or show that it failed. */
  private readonly standIns = new Map<string, Set<{ readonly waiting: boolean }>>();
  /** Child trees; `errorKeys` is undefined while the child is not ready. */
  private readonly children = new Set<{ errorKeys: ReadonlySet<string> | undefined }>();
  private gen: Generation | null = null;
  private genKey: unknown;
  private active = false;
  /** The error keys last handed over. */
  private handed: ReadonlySet<string> = new Set();

  constructor(private readonly options: ReadinessCoreOptions) {
    this.env = options.env ?? browserEnv;
  }

  /** `ReadinessController.register`: also takes the block's inputs (default: none). */
  register(key: string, inputs: readonly unknown[] = []): Registration {
    const entry: Entry = {
      id: this.nextId++,
      key,
      inputs,
      epoch: 0,
      status: undefined,
      failed: false,
      alone: undefined,
    };
    this.entries.set(entry.id, entry);
    this.interruptPaint(); // a new pending block delays ready
    this.scheduleRecheck();
    // oxlint-disable-next-line typescript/no-this-alias -- the handle getters/methods below have their own `this`, so they need the core by name
    const core = this;
    const handleFor = (epoch: number): SettleHandle => ({
      settle: (status) => core.settle(entry, epoch, status),
      unregister: () => core.unregister(entry, epoch),
    });
    let handle = handleFor(entry.epoch);
    let handleEpoch = entry.epoch;
    return {
      id: entry.id,
      key,
      get inputs() {
        return entry.inputs;
      },
      get status() {
        return entry.status;
      },
      get epoch() {
        return entry.epoch;
      },
      get handle() {
        if (handleEpoch !== entry.epoch) {
          handleEpoch = entry.epoch;
          handle = handleFor(entry.epoch);
        }
        return handle;
      },
      settle: (status) => core.settle(entry, entry.epoch, status),
      unregister: () => core.unregister(entry, entry.epoch),
      update: (next) => core.update(entry, next),
    };
  }

  /** Not ready until it is released, or until it failed and everything else is settled. */
  hold(key: string): Hold {
    const registration = this.register(key);
    const entry = this.entries.get(registration.id)!;
    return {
      release: () => registration.unregister(),
      fail: (alone) => {
        entry.alone = alone;
        this.evaluate();
        return () => {
          if (entry.alone === alone) entry.alone = undefined;
        };
      },
    };
  }

  /**
   * A block that reports by itself what the hold `key` waits for: `waiting` while it can still time out, false once it
   * shows the failure. Returns how to take it back.
   */
  standIn(key: string, waiting: boolean): () => void {
    const standIn = { waiting };
    const all = this.standIns.get(key) ?? new Set();
    this.standIns.set(key, all.add(standIn));
    return () => {
      all.delete(standIn);
      if (all.size === 0 && this.standIns.get(key) === all) this.standIns.delete(key);
    };
  }

  /** A child tree joins, not ready yet. */
  join(): ChildTree {
    const child: { errorKeys: ReadonlySet<string> | undefined } = { errorKeys: undefined };
    this.children.add(child);
    this.interruptPaint();
    return {
      settle: (keys) => {
        if (!this.children.has(child)) return;
        child.errorKeys = new Set(keys);
        this.evaluate();
      },
      update: (keys) => {
        if (!this.children.has(child) || child.errorKeys === undefined) return;
        child.errorKeys = new Set(keys);
      },
      reopen: () => {
        if (!this.children.has(child)) return;
        child.errorKeys = undefined;
        this.interruptPaint();
      },
      leave: () => {
        if (this.children.delete(child)) this.evaluate();
      },
    };
  }

  /**
   * Starts a generation when `key` differs (`Object.is`) from the current one. Calling it again
   * with the same key is a no-op, except after `stop()`: then the same generation resumes
   * (StrictMode runs effects twice on mount).
   */
  start(key: unknown): void {
    this.active = true;
    if (this.gen !== null && Object.is(key, this.genKey)) {
      this.resume(this.gen);
      return;
    }
    this.genKey = key;
    this.begin();
  }

  /** Cancels the timer and the paint wait. Idempotent; the core can be started again. */
  stop(): void {
    this.active = false;
    const gen = this.gen;
    if (gen === null) return;
    this.cancelWork(gen);
    if (gen.phase === "painting") gen.phase = "waiting";
  }

  // -- internals ------------------------------------------------------------------------

  private begin(): void {
    const previous = this.gen;
    if (previous !== null) this.cancelWork(previous);
    const gen: Generation = {
      n: ++this.generation,
      phase: "waiting",
      timer: undefined,
      deadline: this.env.now() + this.timeoutMs(),
      recheck: false,
      cancelPaint: undefined,
      errorIds: new Map(),
      timedOut: new Map(),
      silent: new Set(),
      lastWord: false,
      result: 0,
      expired: false,
    };
    for (const e of this.entries.values()) if (e.status === "error") gen.errorIds.set(e.id, e.key);
    this.gen = gen;
    this.options.onStateChange({ ready: false, errors: 0 });
    this.armTimer(gen);
    this.evaluate();
  }

  private resume(gen: Generation): void {
    if (gen.phase === "done") {
      this.options.onStateChange({ ready: true, errors: gen.result });
      this.reportErrorKeys(); // blocks that changed while stopped
      return;
    }
    if (gen.expired) this.expirePending(gen); // blocks that registered while stopped
    else if (gen.timer === undefined) this.armTimer(gen);
    this.evaluate();
  }

  private timeoutMs(): number {
    const ms = this.options.timeout();
    return Number.isNaN(ms) ? 0 : Math.min(Math.max(ms, 0), MAX_TIMER_MS);
  }

  /** Arms the timer for what is left of the deadline (the full timeout on a new generation). */
  private armTimer(gen: Generation): void {
    const left = Math.min(Math.max(gen.deadline - this.env.now(), 0), MAX_TIMER_MS);
    gen.timer = this.env.setTimeout(() => this.onTimer(gen), left);
  }

  private cancelWork(gen: Generation): void {
    if (gen.timer !== undefined) this.env.clearTimeout(gen.timer);
    gen.timer = undefined;
    gen.cancelPaint?.();
    gen.cancelPaint = undefined;
  }

  private isPending(gen: Generation, e: Entry): boolean {
    return e.status === undefined && !gen.timedOut.has(e.id) && !gen.silent.has(e.id);
  }

  private pendingEntries(gen: Generation): Entry[] {
    const out: Entry[] = [];
    for (const e of this.entries.values()) if (this.isPending(gen, e)) out.push(e);
    return out;
  }

  private childPending(): boolean {
    for (const child of this.children) if (child.errorKeys === undefined) return true;
    return false;
  }

  private errorCount(gen: Generation): number {
    // Without a child, per registration (keys may repeat).
    if (this.children.size === 0) return gen.errorIds.size + gen.timedOut.size;
    const keys = new Set([...gen.errorIds.values(), ...gen.timedOut.values()]);
    for (const child of this.children) for (const key of child.errorKeys ?? []) keys.add(key);
    return keys.size;
  }

  /** Arms the "fonts + 2 frames" gate as soon as no block and no child is pending. */
  private evaluate(): void {
    const gen = this.gen;
    if (gen === null || !this.active || gen.phase !== "waiting") return;
    if (this.childPending()) return;
    const pending = this.pendingEntries(gen);
    if (pending.length > 0) {
      if (pending.every((e) => e.alone !== undefined)) this.scheduleLastWord(gen);
      return;
    }
    gen.phase = "painting";
    const cancel = this.env.afterPaint(() => this.onPainted(gen));
    if (gen.phase === "painting") gen.cancelPaint = cancel;
  }

  /** Only failed holds are pending: they are counted or fall silent, unless this commit's effects add something. */
  private scheduleLastWord(gen: Generation): void {
    if (gen.lastWord) return;
    gen.lastWord = true;
    this.env.defer(() => {
      gen.lastWord = false;
      if (this.gen !== gen || gen.phase !== "waiting" || !this.active || this.childPending())
        return;
      const pending = this.pendingEntries(gen);
      if (!pending.every((e) => e.alone !== undefined)) return;
      for (const e of pending) {
        if (this.standIns.has(e.key)) {
          gen.silent.add(e.id);
          continue;
        }
        e.alone!();
        this.settle(e, e.epoch, "error");
      }
      this.evaluate();
    });
  }

  /** A block appeared or changed while the gate was open: the gate result no longer counts. */
  private interruptPaint(): void {
    const gen = this.gen;
    if (gen === null || gen.phase !== "painting") return;
    gen.cancelPaint?.();
    gen.cancelPaint = undefined;
    gen.phase = "waiting";
  }

  private onPainted(gen: Generation): void {
    if (this.gen !== gen || gen.phase !== "painting") return;
    gen.cancelPaint = undefined;
    if (this.pendingEntries(gen).length > 0 || this.childPending()) {
      // Something registered, or its inputs changed, while the gate was open: wait again.
      gen.phase = "waiting";
      this.evaluate();
      return;
    }
    this.finish(gen);
  }

  private onTimer(gen: Generation): void {
    if (this.gen !== gen || gen.phase === "done") return;
    gen.timer = undefined;
    gen.expired = true;
    this.expirePending(gen);
    // Phase "painting" means nothing is pending: the gate (fonts + 2 frames) still has to end.
    this.evaluate();
  }

  /**
   * After expiry a block that registers or changes is not timed out on the spot: its commit's
   * effects have not all run yet (a synchronous block settles in them). One deferred re-check
   * per generation; blocks still unsettled then time out.
   */
  private scheduleRecheck(): void {
    const gen = this.gen;
    if (gen === null || !gen.expired || gen.phase === "done" || gen.recheck) return;
    gen.recheck = true;
    this.env.defer(() => {
      gen.recheck = false;
      if (this.gen !== gen || gen.phase === "done" || !this.active) return;
      this.expirePending(gen);
      this.evaluate();
    });
  }

  /**
   * Every registration still pending counts as one error; `onTimeout` gets their keys. Not a hold that failed, nor one
   * that a waiting block reports.
   */
  private expirePending(gen: Generation): void {
    const pending = this.pendingEntries(gen).filter((e) => {
      if (e.alone !== undefined) return false;
      if (![...(this.standIns.get(e.key) ?? [])].some((s) => s.waiting)) return true;
      gen.silent.add(e.id);
      return false;
    });
    if (pending.length === 0) return;
    for (const e of pending) {
      gen.timedOut.set(e.id, e.key);
      e.failed = true;
    }
    this.options.onTimeout([...new Set(pending.map((e) => e.key))]);
  }

  private finish(gen: Generation): void {
    gen.phase = "done";
    this.cancelWork(gen);
    const errors = this.errorCount(gen);
    gen.result = errors;
    this.options.onStateChange({ ready: true, errors });
    const keys = [...gen.errorIds.values(), ...gen.timedOut.values()];
    this.handed = new Set(keys);
    this.options.onReady({ errors }, keys);
    this.reportErrorKeys(); // a timed-out block may have settled before the gate ended
  }

  /** Hands over the failing blocks' keys when they differ from the last ones (finished generations only). */
  private reportErrorKeys(): void {
    const report = this.options.onErrorKeysChange;
    if (report === undefined || !this.active || this.gen?.phase !== "done") return;
    const keys = new Set<string>();
    for (const e of this.entries.values()) if (e.failed) keys.add(e.key);
    if (keys.size === this.handed.size && [...keys].every((key) => this.handed.has(key))) return;
    this.handed = keys;
    report([...keys]);
  }

  private settle(entry: Entry, epoch: number, status: SettleStatus): void {
    if (this.entries.get(entry.id) !== entry || entry.epoch !== epoch) return; // stale handle
    if (entry.status !== undefined) return; // the first status of an epoch wins
    entry.status = status;
    entry.failed = status === "error";
    const gen = this.gen;
    if (gen !== null && gen.phase !== "done" && status === "error" && !gen.timedOut.has(entry.id))
      gen.errorIds.set(entry.id, entry.key);
    this.reportErrorKeys();
    this.evaluate();
  }

  private update(entry: Entry, inputs: readonly unknown[]): void {
    if (this.entries.get(entry.id) !== entry) return;
    if (sameInputs(entry.inputs, inputs)) return;
    entry.inputs = inputs;
    entry.epoch++;
    entry.status = undefined;
    const gen = this.gen;
    if (gen !== null && gen.phase !== "done") gen.errorIds.delete(entry.id);
    this.interruptPaint();
    this.scheduleRecheck();
  }

  private unregister(entry: Entry, epoch: number): void {
    if (this.entries.get(entry.id) !== entry || entry.epoch !== epoch) return;
    this.entries.delete(entry.id);
    entry.epoch++;
    // A block that SETTLED with error and then unregisters before ready is dropped from the count
    // (it is no longer on the page). A block that TIMED OUT keeps counting after it unregisters:
    // its ready_timeout was already reported, so errors stays equal to those events (over-counting
    // is the safe side for PDF automation). Whether both readings are right is an open decision.
    if (this.gen !== null && this.gen.phase !== "done") this.gen.errorIds.delete(entry.id);
    this.reportErrorKeys();
    this.evaluate();
  }
}

// ---------------------------------------------------------------------------------------
// The hook's logic, React-free
// ---------------------------------------------------------------------------------------

interface Report {
  key: string;
  inputs: readonly unknown[];
  status: SettleStatus;
  /** Number of commits done when the report was made (see `commit`). */
  commits: number;
}

type Reporter = (status: SettleStatus) => void;

/**
 * One block's link to the core. `useBlockSettle` creates one per mounted block and calls
 * `reporter` during render, `attach` / `detach` in an effect keyed on (core, key), and
 * `commit` in an effect after every commit.
 *
 * Effect order is the trap: a child block's effects run BEFORE its parent frame's, so a block
 * can call `reportSettled` before the frame registered it (and again in StrictMode's second
 * pass, or never again if it guards with a ref). The binding therefore remembers the last
 * report and applies it whenever a registration exists whose inputs match the report's.
 *
 * Render purity: `reporter` writes nothing. A render pass may be repeated (StrictMode) or
 * discarded (concurrent rendering), and the frame builds a new, element-wise equal inputs
 * array on every pass. So reports are matched to inputs by element-wise equality, never by
 * array identity, and the function cache is written only in `commit`.
 */
export class BlockBinding {
  private reg: Registration | null = null;
  private reported: Report | null = null;
  /** The function of the last COMMITTED render; written in `commit` only. */
  private cache: { key: string; inputs: readonly unknown[]; fn: Reporter } | null = null;
  private commits = 0;

  /**
   * The `reportSettled` function for this render. The committed function when key and inputs
   * are element-wise equal to the committed ones (stable identity); otherwise a new function
   * that remembers the inputs it was made for: a report made for inputs that are no longer
   * current is ignored. Pure: nothing is stored.
   */
  reporter(key: string, inputs: readonly unknown[]): Reporter {
    const cache = this.cache;
    if (cache !== null && cache.key === key && sameInputs(cache.inputs, inputs)) return cache.fn;
    return (status) => {
      this.reported = { key, inputs, status, commits: this.commits };
      this.flush();
    };
  }

  attach(core: ReadinessCore, key: string, inputs: readonly unknown[]): void {
    this.reg?.unregister();
    this.reg = core.register(key, inputs);
    this.flush();
  }

  detach(): void {
    this.reg?.unregister();
    this.reg = null;
  }

  /**
   * After every commit: publish the inputs, apply a pending report, settle a non-async block.
   * `fn` is the function this render handed to the block; it becomes the committed one.
   */
  commit(inputs: readonly unknown[], async: boolean, fn?: Reporter): void {
    const reg = this.reg;
    if (reg === null) return;
    if (
      fn !== undefined &&
      (this.cache === null || this.cache.key !== reg.key || !sameInputs(this.cache.inputs, inputs))
    ) {
      this.cache = { key: reg.key, inputs, fn };
    }
    if (!sameInputs(reg.inputs, inputs)) {
      // A report from before this change belongs to the old output. Only a report made since
      // the previous commit (i.e. by this render's effects) for equal inputs may survive.
      const report = this.reported;
      if (
        report !== null &&
        (report.commits !== this.commits || !sameInputs(report.inputs, inputs))
      )
        this.reported = null;
      reg.update(inputs);
    }
    this.commits++;
    this.flush();
    if (!async && reg.status === undefined) reg.settle("success");
  }

  private flush(): void {
    const reg = this.reg;
    const report = this.reported;
    if (reg === null || report === null) return;
    if (report.key !== reg.key || !sameInputs(report.inputs, reg.inputs)) return;
    reg.settle(report.status);
  }
}
