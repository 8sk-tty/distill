import { useId, useRef } from "react";
import { ATTR, type ContainerComponentProps } from "../internal/contracts.ts";
import { useRenderContext } from "../renderer/context.ts";
import { useBlockEnvironment } from "../renderer/environment.ts";
import { Select, Tabs, choicePanelId, choiceTabId } from "../ui/index.tsx";
import { holdDraft } from "../slides/ui/draft-guard.ts";
import { breakAttributes, switchCellKey } from "./section-breaks.ts";
import { useBlockHeadingLevel } from "./section-heading.ts";
import {
  type Control,
  type PrintAs,
  currentCandidateText,
  declaredChildren,
  isStaticOutput,
  resolveSwitch,
  switchLabel,
} from "./switch-logic.ts";

interface SwitchProps {
  control: Control;
  label?: string;
  printAs?: PrintAs;
  defaultValue?: string;
}

/**
 * Switch container (design ch.3 / ch.9): shows ONE candidate at a time.
 * - Screen dashboard: tabs (default) or select; narrow is a select whatever `control` says; `segmented`
 *   (reserved) renders as tabs (T1.1 emits the diagnostic). Only the selected candidate is mounted, so
 *   the others never register for readiness.
 * - Report and print have nothing to operate: `printAs` decides (all / current / hide).
 * One element tree in every output (see `planSwitch`): a container, a `top` slot (control, the 「表示中」
 * note, or nothing) and keyed cells. The selected candidate keeps its key and position when the output
 * changes (screen -> print on Ctrl+P), so it is never remounted; only attributes and the other cells change.
 * The selection is derived on every render (state, then `defaultValue`, then the first usable candidate)
 * and is written to `state.switch` only when the user picks something.
 * Candidates get the width this switch got from its container (design: a candidate's own colSpan is ignored).
 */
export function Switch({ block, childNodes, renderChild }: ContainerComponentProps<SwitchProps>) {
  const ctx = useRenderContext();
  const env = useBlockEnvironment();
  const own = useRef<HTMLDivElement>(null);
  // Unique per renderer instance (the offscreen print tree can mount the same block ids): useId + block id.
  const choiceBase = `${useId()}-${block.id}`;
  const Heading = `h${useBlockHeadingLevel()}` as const;
  const props = block.props;
  const isStatic = isStaticOutput(ctx.mode, ctx.target);
  // Only candidates that render something are offered (no empty tab / option, no lone heading); the same
  // rule planGrid uses. A selection that renders nothing falls back like a stale id. They follow `order`
  // like grid cells; the one shown by default is the first in document order.
  const output = resolveSwitch({
    childNodes,
    allChildren: declaredChildren(ctx.document.root, block.id) ?? childNodes,
    mode: ctx.mode,
    tier: ctx.tier,
    isStatic,
    props,
    values: ctx.state.filters,
    stateId: ctx.state.switch[block.id],
  });
  if (!output || output.plan.cells.length === 0) return null;
  const { candidates, selected, plan } = output;

  const label = switchLabel(props.label, block.title, block.id);
  let top = null;
  if (ctx.mode === "slides" && ctx.target === "print") {
    // Nothing to operate on paper: the slide names the candidate it shows.
    top = (
      <p className="ds:[margin:revert] ds:text-sm">
        {currentCandidateText(env.messages.currentCandidate, selected.label)}
      </p>
    );
  } else if (plan.top === "tabs" || plan.top === "select") {
    const choice = {
      label,
      items: candidates.map((c) => ({ id: c.id, label: c.label })),
      value: selected.id,
      onChange: (id: string) => {
        // On a slide another candidate is another plan, which may take an open edit form away.
        if (ctx.mode === "slides" && holdDraft(own.current?.closest("[data-distill-slides]")))
          return;
        ctx.setSwitch(block.id, id);
      },
    };
    top = plan.top === "tabs" ? <Tabs {...choice} id={choiceBase} /> : <Select {...choice} />;
  } else if (plan.top === "current") {
    top = (
      <p className="ds:[margin:revert] ds:text-sm">
        {currentCandidateText(env.messages.currentCandidate, selected.label)}
      </p>
    );
  }

  return (
    <div
      ref={own}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: isStatic && plan.top === "none" ? "var(--ds-grid-gap)" : 12,
        minWidth: 0,
      }}
    >
      {top}
      {plan.cells.map(({ candidate, panel, heading }) => (
        <div
          key={candidate.node.path}
          {...(panel && plan.top === "tabs" && !(ctx.mode === "slides" && ctx.target === "print")
            ? {
                role: "tabpanel",
                id: choicePanelId(choiceBase, candidate.id),
                "aria-labelledby": choiceTabId(choiceBase, candidate.id),
              }
            : {})}
          {...breakAttributes(ctx, switchCellKey(candidate.node.path))}
          style={{ minWidth: 0 }}
        >
          {heading ? (
            // `styles/print/base.css` keeps this heading with what follows it.
            <Heading
              {...{ [ATTR.candidateHeading]: "" }}
              className="ds:[margin:revert] ds:[font-size:revert] ds:font-semibold"
            >
              {candidate.label}
            </Heading>
          ) : null}
          {renderChild(candidate.node, env.width)}
        </div>
      ))}
    </div>
  );
}
