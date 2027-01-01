// The controls of the switches a slide item (or a whole section of a slide) was reached through: the
// planner puts the selected candidate on the slide in the switch's place, so the switch container is
// not mounted for it.
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { useContext, useId, useRef, type ReactNode } from "react";
import {
  currentCandidateText,
  isStaticOutput,
  resolveSwitch,
  switchLabel,
} from "../containers/switch-logic.ts";
import { visibleNodes } from "../layout/visible.ts";
import { useRenderContext } from "../renderer/context.ts";
import { currentSlide, SlidesControllerContext } from "../renderer/slides-controller.ts";
import { Select, Tabs, choicePanelId, choiceTabId } from "../ui/index.tsx";
import { SWITCH_GAP_PX, SWITCH_SLOT_PX } from "./plan/constants.ts";
import { holdDraft } from "./ui/draft-guard.ts";
import { scopeOf } from "./ui/focus-scope.ts";
import { useIsomorphicLayoutEffect } from "../layout/tier.ts";

/** A candidate chosen with a control of the deck, kept until the deck has drawn the replan. */
export interface UsedControl {
  /** The switch. */
  path: string;
  id: string;
  candidate: string;
  /** The slide number asked for when it was picked. */
  asked: number;
  /** The control's slot, while the focus it had is still to be given to a new one. */
  focus?: Element;
  /** The deck has asked for the slide the control moved to. */
  followed: boolean;
}

/**
 * Deck element → the control that was used. A replan can move a control (a switch that mixes a
 * section and a block): the deck then shows its slide, and the new control takes the focus back.
 */
const used = new WeakMap<Element, UsedControl>();
const DECK = "[data-distill-slides]";

export function usedControl(deck: Element): UsedControl | undefined {
  return used.get(deck);
}

/** Kept longer than the replan, a use would move the slide or the focus at some later change. */
export function forgetUsedControl(deck: Element): void {
  used.delete(deck);
}

/** Tabs or a select on screen, the 「表示中」 line in print, in a slot of the planned height. */
function SwitchControl({ node, children }: { node: OkBlockNode; children: ReactNode }): ReactNode {
  const ctx = useRenderContext();
  const controller = useContext(SlidesControllerContext);
  const slot = useRef<HTMLDivElement>(null);
  useIsomorphicLayoutEffect(() => {
    // Not a copy in the overview: it cannot take the focus, and would use up what the real control is owed.
    if (!slot.current?.closest("[data-distill-slide-box]")) return;
    const deck = slot.current.closest(DECK);
    const last = deck && used.get(deck);
    // Still connected: the control that was used did not move.
    if (last?.path !== node.path || !last.focus || last.focus.isConnected) return;
    last.focus = undefined;
    // The document, not a shadow root: focus lost inside one reads as body here, focus outside it does not.
    const focused = document.activeElement;
    if (focused && focused !== document.body) return;
    slot.current?.querySelector<HTMLElement>('[aria-selected="true"], select')?.focus();
  }, [node.path]);
  const block = node.block as Extract<OkBlockNode["block"], { type: "switch" }>;
  const base = `${useId()}-${block.id}`;
  const props = block.props as Parameters<typeof resolveSwitch>[0]["props"] & { label?: string };
  const output = resolveSwitch({
    childNodes: visibleNodes(node.children, ctx.mode, undefined, ctx.state.filters),
    values: ctx.state.filters,
    allChildren: node.children,
    mode: ctx.mode,
    tier: ctx.tier,
    isStatic: isStaticOutput(ctx.mode, ctx.target),
    props,
    stateId: ctx.state.switch[block.id],
  });
  if (!output) return children;
  const { candidates, selected, plan } = output;
  const print = ctx.target === "print";
  const tabs = !print && plan.top === "tabs";
  const choice = {
    label: switchLabel(props.label, block.title, block.id),
    items: candidates.map((c) => ({ id: c.id, label: c.label })),
    value: selected.id,
    onChange: (id: string) => {
      const own = slot.current;
      const deck = own?.closest(DECK);
      // Another candidate is another plan, and may take the form away.
      if (holdDraft(deck)) return;
      // Not every browser focuses a button on click: the slide follows either way.
      if (own && deck)
        used.set(deck, {
          path: node.path,
          id: block.id,
          candidate: id,
          asked: controller?.slide ?? currentSlide(ctx.state.slide),
          focus: own.contains(scopeOf(own).activeElement) ? own : undefined,
          followed: false,
        });
      ctx.setSwitch(block.id, id);
    },
  };
  return (
    <>
      <div ref={slot} style={{ height: SWITCH_SLOT_PX, marginBottom: SWITCH_GAP_PX }}>
        {print ? (
          <p className="ds:m-0 ds:text-sm">
            {currentCandidateText(ctx.messages.currentCandidate, selected.label)}
          </p>
        ) : tabs ? (
          <Tabs {...choice} id={base} />
        ) : (
          <Select {...choice} />
        )}
      </div>
      <div
        {...(tabs
          ? {
              role: "tabpanel",
              id: choicePanelId(base, selected.id),
              "aria-labelledby": choiceTabId(base, selected.id),
            }
          : {})}
      >
        {children}
      </div>
    </>
  );
}

/** `switches` as the plan lists them, innermost first. */
export function SwitchControls({
  switches,
  children,
}: {
  switches: readonly OkBlockNode[];
  children: ReactNode;
}): ReactNode {
  return switches.reduce<ReactNode>(
    (inside, node) => (
      <SwitchControl key={node.path} node={node}>
        {inside}
      </SwitchControl>
    ),
    children,
  );
}
