// A custom Distill block: a written summary with its good and bad points. Copy this file into your
// app and edit it.
//
//   <DistillRenderer document={doc} blocks={[insightCard]} />
//
//   { "id": "review", "type": "custom", "name": "insight-card", "title": "今月の考察",
//     "props": { "summary": "受注は伸びた。", "highlights": [{ "text": "新規の受注が増えた" }] } }
//
// The text is shown as plain text: HTML or markdown in it is not interpreted.
// Styled with your Tailwind theme and shadcn variables (card, border, muted-foreground, destructive).
// Next.js App Router: the module that passes `blocks` to DistillRenderer needs "use client".
import { type BlockComponentProps, defineBlock } from "@8sk-tty/distill";
import { z } from "zod";

const points = z.array(z.object({ text: z.string().min(1) })).nullish();

export const insightCardProps = z.object({
  summary: z.string().min(1),
  highlights: points,
  concerns: points,
});

function Points(props: { label: string; items: z.output<typeof points>; tone: string }) {
  if (!props.items?.length) return null;
  return (
    <div className="mt-3">
      <p className={`text-sm font-medium ${props.tone}`}>{props.label}</p>
      <ul className="mt-1 list-disc pl-5 text-sm">
        {props.items.map((item, i) => (
          // The list is replaced as a whole with the document, so the position identifies an item.
          <li key={i}>{item.text}</li>
        ))}
      </ul>
    </div>
  );
}

function InsightCard({ block }: BlockComponentProps<z.output<typeof insightCardProps>>) {
  const { summary, highlights, concerns } = block.props;
  return (
    <div className="rounded-lg border border-border bg-card p-4 text-card-foreground">
      {block.title ? <h3 className="font-semibold">{block.title}</h3> : null}
      <p className="mt-2 text-sm whitespace-pre-wrap">{summary}</p>
      <Points label="良い点" items={highlights} tone="text-muted-foreground" />
      <Points label="気になる点" items={concerns} tone="text-destructive" />
    </div>
  );
}

export const insightCard = defineBlock({
  name: "insight-card",
  props: insightCardProps,
  component: InsightCard,
});
