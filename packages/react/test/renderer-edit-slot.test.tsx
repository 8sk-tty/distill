// useEditHandlerMissing (the diagnostic part of useEditSlot) reports `edit_handler_missing` once per DOCUMENT VERSION, not once per mount: the
// reporter's dedupe resets with the version and frames keyed by path do not remount, so the effect
// must re-run when the version changes. No DOM here, so the hook runs against a tiny dispatcher that
// records the effects and re-runs one when its deps changed (React's own rule).
import { describe, expect, test } from "bun:test";
import * as React from "react";
import { reporterForVersion } from "../src/renderer/diagnostics.ts";
import { RenderContext } from "../src/renderer/context.ts";
import { useEditHandlerMissing } from "../src/renderer/edit-slot.tsx";
import { InternalsContext } from "../src/renderer/internals.ts";
import type { RendererDiagnostic } from "../src/types.ts";

const SHARED = (React as unknown as Record<string, { H: unknown }>)
  .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE!;

interface Harness {
  render(ctx: object, internals: object): void;
}

/** A stand-in component, so the hook is called from a function the hooks lint rule accepts. */
function Probe() {
  useEditHandlerMissing();
  return null;
}

/** Runs `useEditHandlerMissing` like a mounted component: render() = one render + its effect commit. */
function mount(): Harness {
  let slots: { deps: readonly unknown[] | undefined }[] = [];
  let first = true;
  return {
    render(ctx, internals) {
      let index = 0;
      const pending: (() => void)[] = [];
      const values = new Map<unknown, unknown>([
        [RenderContext, ctx],
        [InternalsContext, internals],
      ]);
      const previous = SHARED.H;
      SHARED.H = {
        useContext: (c: unknown) => values.get(c),
        useEffect(fn: () => void, deps?: readonly unknown[]) {
          const i = index++;
          const old = slots[i];
          const changed =
            first || !old?.deps || !deps || deps.some((d, k) => !Object.is(d, old.deps![k]));
          slots[i] = { deps };
          if (changed) pending.push(fn);
        },
      };
      try {
        Probe();
      } finally {
        SHARED.H = previous;
      }
      first = false;
      for (const run of pending) run();
    },
  };
}

describe("useEditHandlerMissing: edit_handler_missing per document version", () => {
  test("reports again when the document version changes, once per version", () => {
    const out: RendererDiagnostic[] = [];
    // the real reporter: deduped by code + path within a version, fresh for the next one
    let holder = reporterForVersion(undefined, 1, (d) => out.push(d));
    const report = (d: RendererDiagnostic) => holder.reporter.report(d);
    const ctx = { editable: true, onBlockEdit: undefined, target: "screen", report };
    const h = mount();

    h.render(ctx, { documentVersion: 1 });
    expect(out.map((d) => d.code)).toEqual(["edit_handler_missing"]);
    // a re-render of the same version: nothing more
    h.render(ctx, { documentVersion: 1 });
    expect(out).toHaveLength(1);
    // a new document with the same frame mounted: reported again
    holder = reporterForVersion(holder, 2, (d) => out.push(d));
    h.render(ctx, { documentVersion: 2 });
    expect(out).toHaveLength(2);
    h.render(ctx, { documentVersion: 2 });
    expect(out).toHaveLength(2);
  });

  test("reports nothing when the handler is given, or on the print tree", () => {
    const out: RendererDiagnostic[] = [];
    const report = (d: RendererDiagnostic) => out.push(d);
    mount().render(
      { editable: true, onBlockEdit: () => {}, target: "screen", report },
      { documentVersion: 1 },
    );
    mount().render(
      { editable: true, onBlockEdit: undefined, target: "print", report },
      { documentVersion: 1 },
    );
    expect(out).toEqual([]);
  });
});
