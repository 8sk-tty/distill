// The button-print state machine (T2.1). React-free so `bun test` covers it: every effect it has
// (mounting the offscreen copy, the html marker, waiting for the copy, window.print(), the
// afterprint / return events) goes through `PrintEnv`. The React wrapper is in `seams.ts`,
// the browser implementation of `PrintEnv` in `env.ts`.
//
// One run: marker on → copy mounted → wait for its container and its own readiness →
// window.print() → cleanup on afterprint or when the user returns (or on unmount).
// A second `print()` while a run is active returns the same promise.

export interface PrintEnv {
  /** Mounts / unmounts the offscreen print tree (a React state change). */
  setMounted(on: boolean): void;
  /** Takes `html[data-distill-printing]`; the returned release is idempotent. */
  acquireMarker(): () => void;
  /** Resolves when the copy inside `container` settled (and fonts and two frames passed). */
  waitReady(container: HTMLElement, signal: AbortSignal): Promise<void>;
  /** `window.print()` (blocks in some browsers until the dialog closes). */
  print(): void;
  /** Subscribes to `afterprint`; returns the unsubscribe. */
  onAfterPrint(cb: () => void): () => void;
  /** Subscribes to "the user is back" (focus / page visible again); returns the unsubscribe. */
  onReturn(cb: () => void): () => void;
}

interface Run {
  promise: Promise<void>;
  finish(): void;
}

export class PrintController {
  private attached = false;
  private run: Run | undefined;
  private container: HTMLElement | undefined;
  private readonly containerWaiters = new Set<(el: HTMLElement) => void>();

  constructor(private readonly env: PrintEnv) {}

  /** True from the `print()` call until cleanup. */
  get running(): boolean {
    return this.run !== undefined;
  }

  /** Mount effect: allows runs. The returned detach (unmount) cancels the active run. */
  attach(): () => void {
    this.attached = true;
    return () => {
      this.attached = false;
      this.run?.finish();
    };
  }

  /** Ref of the portal container: `null` when it unmounted. */
  setContainer(el: HTMLElement | null): void {
    this.container = el ?? undefined;
    if (el) {
      for (const waiter of [...this.containerWaiters]) waiter(el);
      this.containerWaiters.clear();
    }
  }

  print(): Promise<void> {
    if (this.run) return this.run.promise;
    if (!this.attached) return Promise.resolve();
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
      if (!container || signal.aborted) return;
      await this.env.waitReady(container, signal);
      if (signal.aborted) return;
      // Subscribed before the call: some browsers fire afterprint before print() returns.
      cleanups.push(this.env.onAfterPrint(run.finish));
      this.env.print();
      if (signal.aborted) return;
      cleanups.push(this.env.onReturn(run.finish));
    } catch {
      run.finish();
    }
  }

  private whenContainer(signal: AbortSignal): Promise<HTMLElement | undefined> {
    if (this.container) return Promise.resolve(this.container);
    return new Promise((resolve) => {
      const waiter = (el: HTMLElement) => {
        signal.removeEventListener("abort", onAbort);
        resolve(el);
      };
      const onAbort = () => {
        this.containerWaiters.delete(waiter);
        resolve(undefined);
      };
      this.containerWaiters.add(waiter);
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }
}
