import type { ContainerComponentProps } from "../internal/contracts.ts";
import { PAIR_GAP_PX } from "../internal/geometry.ts";
import { useBlockEnvironment } from "../renderer/environment.ts";
import { useRenderContext } from "../renderer/context.ts";
import { Select, Tabs } from "../ui/index.tsx";
import {
  type Control,
  type PrintAs,
  candidatesOf,
  chooseControl,
  currentCandidateText,
  isStaticOutput,
  printAsOf,
  selectedCandidate,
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
 * The selection is derived on every render (state, then `defaultValue`, then the first usable candidate)
 * and is written to `state.switch` only when the user picks something.
 * Candidates get the width this switch got from its container (design: a candidate's own colSpan is ignored).
 */
export function Switch({ block, childNodes, renderChild }: ContainerComponentProps<SwitchProps>) {
  const ctx = useRenderContext();
  const env = useBlockEnvironment();
  const props = block.props;
  const candidates = candidatesOf(childNodes);
  const selected = selectedCandidate(candidates, ctx.state.switch[block.id], props.defaultValue);
  if (candidates.length === 0 || !selected) return null;

  if (isStaticOutput(ctx.mode, ctx.target)) {
    const printAs = printAsOf({ control: props.control, printAs: props.printAs }, candidates.length);
    if (printAs === "hide") return null;
    if (printAs === "current") {
      return (
        <div style={{ minWidth: 0 }}>
          <p className="ds:text-sm">{currentCandidateText(env.messages.currentCandidate, selected.label)}</p>
          {renderChild(selected.node, env.width)}
        </div>
      );
    }
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: PAIR_GAP_PX, minWidth: 0 }}>
        {candidates.map((c) => (
          <section key={c.node.path} style={{ minWidth: 0 }}>
            <h3 className="ds:font-semibold">{c.label}</h3>
            {renderChild(c.node, env.width)}
          </section>
        ))}
      </div>
    );
  }

  const control = chooseControl(props.control, ctx.tier);
  const Choice = control === "tabs" ? Tabs : Select;
  const label = props.label ?? block.title ?? block.id;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
      <Choice
        label={label}
        items={candidates.map((c) => ({ id: c.id, label: c.label }))}
        value={selected.id}
        onChange={(id) => ctx.setSwitch(block.id, id)}
      />
      {/* ChoiceProps carries no ids, so the panel cannot point at its tab with aria-labelledby: it is named by the candidate label. */}
      <div key={selected.node.path} role={control === "tabs" ? "tabpanel" : "group"} aria-label={selected.label} style={{ minWidth: 0 }}>
        {renderChild(selected.node, env.width)}
      </div>
    </div>
  );
}
