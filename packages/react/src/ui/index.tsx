// STUB (stage 0). Owner from stage 1: T1.11. Keep the exported names and props.
import type { BadgeProps, BannerProps, CardProps, ChoiceProps, FallbackProps, SkeletonProps } from "../internal/contracts.ts";

export function Card({ title, description, children, footer }: CardProps) {
  return (
    <section className="ds:rounded-lg ds:border ds:p-4">
      {title !== undefined && <h3 className="ds:font-semibold">{title}</h3>}
      {description !== undefined && <p className="ds:text-sm">{description}</p>}
      {children}
      {footer}
    </section>
  );
}

export function Badge({ tone, children }: BadgeProps) {
  return <span data-tone={tone}>{children}</span>;
}

export function Skeleton({ height = 80 }: SkeletonProps) {
  return <div aria-hidden="true" style={{ height }} />;
}

export function Fallback({ kind, title, message, blockId }: FallbackProps) {
  return (
    <div role="note" data-fallback={kind} data-block-id={blockId}>
      {title !== undefined && <strong>{title}</strong>} {message}
    </div>
  );
}

export function Banner({ tone, children }: BannerProps) {
  return (
    <div role="status" data-tone={tone}>
      {children}
    </div>
  );
}

export function Tabs({ label, items, value, onChange }: ChoiceProps) {
  return (
    <div role="tablist" aria-label={label}>
      {items.map((i) => (
        <button key={i.id} type="button" role="tab" aria-selected={i.id === value} onClick={() => onChange(i.id)}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

export function Select({ label, items, value, onChange }: ChoiceProps) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {items.map((i) => (
        <option key={i.id} value={i.id}>
          {i.label}
        </option>
      ))}
    </select>
  );
}
