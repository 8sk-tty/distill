// A custom Distill block: one number with its change. Copy this file into your app and edit it.
//
//   <DistillRenderer document={doc} blocks={[kpiCard]} />
//
//   { "id": "orders", "type": "custom", "name": "kpi-card", "title": "受注件数",
//     "props": { "value": 1240, "unit": "件", "change": 0.12 } }
//
// Styled with your Tailwind theme and shadcn variables (card, border, muted-foreground, destructive).
// Next.js App Router: the module that passes `blocks` to DistillRenderer needs "use client".
import { type BlockComponentProps, defineBlock } from "@8sk-tty/distill";
import { z } from "zod";

export const kpiCardProps = z.object({
  /** The number to show. `null` means there is no value. */
  value: z.number().nullable(),
  /** Text after the number. */
  unit: z.string().nullish(),
  /** Change from the previous period as a ratio: 0.12 is +12%. */
  change: z.number().nullish(),
  /** A short line under the number. */
  note: z.string().nullish(),
});

function KpiCard({ block, format }: BlockComponentProps<z.output<typeof kpiCardProps>>) {
  const { value, unit, change, note } = block.props;
  const changeText =
    typeof change === "number"
      ? format.number(change, {
          style: "percent",
          signDisplay: "exceptZero",
          maximumFractionDigits: 1,
        })
      : null;
  // The colour follows the text: a fall that is rounded to 0% has no minus sign and is not red.
  const fell = changeText !== null && /[-−]/.test(changeText);
  return (
    <div className="rounded-lg border border-border bg-card p-4 text-card-foreground">
      {block.title ? <h3 className="text-sm text-muted-foreground">{block.title}</h3> : null}
      <p className="mt-1 text-3xl font-semibold tabular-nums">
        {format.number(value)}
        {unit && value !== null ? <span className="text-base font-normal">{unit}</span> : null}
      </p>
      {changeText !== null ? (
        <p className={`text-sm ${fell ? "text-destructive" : "text-muted-foreground"}`}>
          {changeText}
        </p>
      ) : null}
      {note ? <p className="mt-2 text-sm text-muted-foreground">{note}</p> : null}
    </div>
  );
}

export const kpiCard = defineBlock({ name: "kpi-card", props: kpiCardProps, component: KpiCard });
