// The button-print state machine (T2.1). React-free so `bun test` covers it: every effect it has
// (mounting the offscreen copy, the html marker, waiting for the copy, window.print(), the
// afterprint / return events) goes through `PrintEnv`. The React wrapper is in `seams.ts`,
// the browser implementation of `PrintEnv` in `env.ts`.
//
// One run: marker on → copy mounted → wait for its container and its own readiness →
// window.print() → cleanup on afterprint or when the user returns (or on unmount).
// A second `print()` while a run is active returns the same promise.
//
// Invariant: window.print() never runs while the marker is set unless a print copy exists in the
// attached container (the print CSS hides the whole body). Every other way a run can end
// (nothing to print, container never or no longer there, no copy, cap) cleans up WITHOUT printing.

export interface PrintTimings {
  /** The portal mounts one commit after `setMounted(true)`; this is the bound for it. */
  containerWaitMs: number;
  /**
   * Last resort after `window.print()` returned: ends the run if neither `afterprint` nor a return
   * event ever comes (a no-op print() in a sandboxed iframe, "prevent dialogs"). Generous on purpose:
   * Safari / iOS return from print() before the dialog closes, so a return alone must not end it.
   */
  lastResortMs: number;
}

export const DEFAULT_TIMINGS: PrintTimings = { containerWaitMs: 5_000, lastResortMs: 10 * 60_000 };

export interface PrintEnv {
  /** False when there is no print tree to render (an unreadable document): no run is started. */
  canPrint(): boolean;
  /** Mounts / unmounts the offscreen print tree (a React state change). */
  setMounted(on: boolean): void;
  /** Takes `html[data-distill-printing]`; the returned release is idempotent. */
  acquireMarker(): () => void;
  /**
   * Resolves `true` when the copy inside `container` settled (fonts and two frames passed) and
   * `window.print()` may run; `false` when there is no copy to print or the wait was aborted.
   */
  waitReady(container: HTMLElement, signal: AbortSignal): Promise<boolean>;
  /** `window.print()` (blocks in some browsers until the dialog closes). */
  print(): void;
  /** Subscribes to `afterprint`; returns the unsubscribe. */
  onAfterPrint(cb: () => void): () => void;
  /** Subscribes to "the user is back" (focus / page visible again); returns the unsubscribe. */
  onReturn(cb: () => void): () => void;
}

interface Run {
  promise: Promise<void>;
  /** True once `window.print()` was called. */
  printed: boolean;
  finish(): void;
}

export class PrintController {
  private attached = false;
  private everAttached = false;
  /** `print()` calls made before the first `attach()`: they start when it happens. */
  private early: { promise: Promise<void>; resolve: () => void } | undefined;
  private run: Run | undefined;
  private container: HTMLElement | undefined;
  private readonly containerWaiters = new Set<(el: HTMLElement) => void>();

  private readonly timings: PrintTimings;

  constructor(
    private readonly env: PrintEnv,
    timings: Partial<PrintTimings> = {},
  ) {
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
  }

  /** True from the `print()` call until cleanup. */
  get running(): boolean {
    return this.run !== undefined;
  }

  /**
   * Mount effect: allows runs. The returned detach (unmount) ends the active run: at once if
   * window.print() was already called, otherwise after one microtask unless attach() ran again.
   */
  attach(): () => void {
    this.attached = true;
    this.everAttached = true;
    const early = this.early;
    if (early) {
      this.early = undefined;
      void this.begin().then(early.resolve);
    }
    return () => {
      this.attached = false;
      const run = this.run;
      if (!run) return;
      if (run.printed) return run.finish();
      // Not printed yet: React StrictMode (dev) simulates an unmount and re-runs the effects right
      // away. Wait one microtask: a re-attach by then keeps the run (and the early print() it serves).
      queueMicrotask(() => {
        if (!this.attached && this.run === run) run.finish();
      });
    };
  }

  /** Ref of the portal container: `null` when it unmounted. */
  setContainer(el: HTMLElement | null): void {
    this.container = el ?? undefined;
    if (el) {
      // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: a waiter can register another waiter while the set is iterated
      for (const waiter of [...this.containerWaiters]) waiter(el);
      this.containerWaiters.clear();
      return;
    }
    // The portal went away under an active run: nothing is left to print. Wait one microtask so a
    // ref cycle (null, then the element again: React 19 StrictMode does it on mount) is not taken
    // for a removal.
    const run = this.run;
    if (run) {
      queueMicrotask(() => {
        if (!this.container && this.run === run) run.finish();
      });
    }
  }

  print(): Promise<void> {
    if (this.run) return this.run.promise;
    if (!this.attached) {
      // Before the first attach (a layout-phase caller beats the passive effect): queue it.
      // After an unmount: nothing to do.
      if (this.everAttached) return Promise.resolve();
      this.early ??= (() => {
        let resolve!: () => void;
        const promise = new Promise<void>((r) => (resolve = r));
        return { promise, resolve };
      })();
      return this.early.promise;
    }
    return this.begin();
  }

  private begin(): Promise<void> {
    if (this.run) return this.run.promise;
    if (!this.env.canPrint()) return Promise.resolve();
    return this.start().promise;
  }

  private start(): Run {
    const env = this.env;
    const abort = new AbortController();
    const cleanups: (() => void)[] = [];
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    const run: Run = {
      promise,
      printed: false,
      finish: () => {
        if (abort.signal.aborted) return;
        abort.abort();
        for (const cleanup of cleanups.reverse()) cleanup();
        if (this.run === run) this.run = undefined;
        resolve();
      },
    };
    this.run = run;
    // The marker is on before anything else: window.print() always happens inside it.
    cleanups.push(env.acquireMarker());
    env.setMounted(true);
    cleanups.push(() => env.setMounted(false));
    void this.execute(run, abort.signal, cleanups);
    return run;
  }

  private async execute(run: Run, signal: AbortSignal, cleanups: (() => void)[]): Promise<void> {
    try {
      const container = await this.whenContainer(signal);
      if (!container) return run.finish(); // never mounted (or already finished: finish is idempotent)
      const copyReady = await this.env.waitReady(container, signal);
      if (signal.aborted) return;
      if (!copyReady) return run.finish(); // no copy to print
      // Subscribed before the call: some browsers fire afterprint before print() returns.
      cleanups.push(this.env.onAfterPrint(run.finish));
      run.printed = true;
      this.env.print();
      if (signal.aborted) return;
      cleanups.push(this.env.onReturn(run.finish));
      const lastResort = setTimeout(run.finish, this.timings.lastResortMs);
      cleanups.push(() => clearTimeout(lastResort));
    } catch {
      run.finish();
    }
  }

  private whenContainer(signal: AbortSignal): Promise<HTMLElement | undefined> {
    if (this.container) return Promise.resolve(this.container);
    return new Promise((resolve) => {
      const stop = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        this.containerWaiters.delete(waiter);
      };
      const waiter = (el: HTMLElement) => {
        stop();
        resolve(el);
      };
      const onAbort = () => {
        stop();
        resolve(undefined);
      };
      // The portal never appeared (the renderer did not place `pipeline.portal`): give up.
      const timer = setTimeout(onAbort, this.timings.containerWaitMs);
      this.containerWaiters.add(waiter);
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }
}
