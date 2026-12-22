// The controls of the switches a slide item (or a whole section of a slide) was reached through: the
// planner puts the selected candidate on the slide in the switch's place, so the switch container is
// not mounted for it.
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { useId, type ReactNode } from "react";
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

/** Tabs or a select on screen, the 「表示中」 line in print, in a slot of the planned height. */
function SwitchControl({ node, children }: { node: OkBlockNode; children: ReactNode }): ReactNode {
  const ctx = useRenderContext();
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
    onChange: (id: string) => ctx.setSwitch(block.id, id),
  };
  return (
    <>
      <div style={{ height: SWITCH_SLOT_PX, marginBottom: SWITCH_GAP_PX }}>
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
