// STUB (stage 0). Owner from stage 1: T1.2. Keep the exported signature.
import type { ContainerComponentProps } from "../internal/contracts.ts";

export function Grid({ childNodes, renderChild }: ContainerComponentProps<{ columns?: 12 } | undefined>) {
  return (
    <div className="ds:grid ds:grid-cols-12 ds:gap-4">
      {childNodes.map((n) => (
        <div key={n.path} className="ds:col-span-12">
          {renderChild(n, { kind: "grid", span: 12 })}
        </div>
      ))}
    </div>
  );
}
