// The controls of the switches a slide item (or a whole section of a slide) was reached through: the
// planner puts the selected candidate on the slide in the switch's place, so the switch container is
// not mounted for it.
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import {
  currentCandidateText,
  isStaticOutput,
  resolveSwitch,
  switchLabel,
} from "../containers/switch-logic.ts";
import { visibleNodes } from "../layout/visible.ts";
import { useRenderContext } from "../renderer/context.ts";
import { Select, Tabs, choicePanelId, choiceTabId } from "../ui/index.tsx";
import { SWITCH_GAP_PX, SWITCH_SLOT_PX } from "./plan/constants.ts";

/**
 * Deck element → the control that was used, by switch path. A switch that mixes a section and a block
 * moves its control between the slide and the block on a change, which mounts a new one: it takes the
 * focus back.
 */
const used = new WeakMap<Element, { path: string; element: Element }>();
const DECK = "[data-distill-slides]";

/**
 * A use lasts for one replan: a new control has taken the focus by the time its slide calls this (a
 * child's layout effects run first). Kept longer, it would take the focus on a later visit.
 */
export function forgetUsedControl(slide: Element): void {
  const deck = slide.closest(DECK);
  if (deck) used.delete(deck);
}

/** Tabs or a select on screen, the 「表示中」 line in print, in a slot of the planned height. */
function SwitchControl({ node, children }: { node: OkBlockNode; children: ReactNode }): ReactNode {
  const ctx = useRenderContext();
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const deck = slot.current?.closest(DECK);
    const last = deck && used.get(deck);
    // Still connected: the control that was used did not move.
    if (!deck || last?.path !== node.path || last.element.isConnected) return;
    used.delete(deck);
    const focused = document.activeElement;
    if (focused && focused !== document.body) return;
    slot.current?.querySelector<HTMLElement>('[aria-selected="true"], select')?.focus();
  }, [node.path]);
  const block = node.block as Extract<OkBlockNode["block"], { type: "switch" }>;
  const base = `${useId()}-${block.id}`;
  const props = block.props as Parameters<typeof resolveSwitch>[0]["props"] & { label?: string };
  const output = resolveSwitch({
    childNodes: visibleNodes(node.children, ctx.mode),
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
      const element = document.activeElement;
      const deck = slot.current?.closest(DECK);
      if (deck && element && slot.current?.contains(element))
        used.set(deck, { path: node.path, element });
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
