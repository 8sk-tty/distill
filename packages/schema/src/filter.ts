import { z } from "zod";

/** Filter wire shape, defined in v0.1 and applied from v0.2 (ADR 0002). No `x-*` keys. */
export const filterSchema = z.strictObject({
  id: z.string().min(1),
  type: z.enum(["select", "multi_select", "date_range", "search"]),
  label: z.string().optional(),
  options: z.array(z.string()).optional(),
  bindings: z.array(z.strictObject({ dataset: z.string().min(1), field: z.string().min(1) })),
});

export type Filter = z.output<typeof filterSchema>;
