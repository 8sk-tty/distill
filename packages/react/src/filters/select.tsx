import { Select } from "../ui/index.tsx";
import { COLUMN, LABEL } from "./classes.ts";

export interface SelectFilterProps {
  label: string;
  options: readonly string[];
  /** `""` is "no restriction". */
  value: string;
  allLabel: string;
  onChange(value: string): void;
}

export function SelectFilter({ label, options, value, allLabel, onChange }: SelectFilterProps) {
  const items = [
    { id: "", label: allLabel },
    // an empty string cannot be told apart from "no restriction"
    ...options.filter((o) => o !== "").map((o) => ({ id: o, label: o })),
  ];
  return (
    <div className={COLUMN}>
      <span className={LABEL}>{label}</span>
      <Select label={label} items={items} value={value} onChange={onChange} />
    </div>
  );
}
