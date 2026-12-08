import { Component, type ReactNode } from "react";
import type { DistillErrorEvent } from "../types.ts";
import { createBoundaryGuard, deriveFromError, deriveFromProps, INITIAL_BOUNDARY, type BoundaryState } from "./boundary-state.ts";

interface Props {
  blockId: string;
  /** Changes with the document: a new document gives a failed block another chance. */
  resetKey: unknown;
  emit(event: DistillErrorEvent): void;
  /** Shown instead of the block after it threw (a `render-error` Fallback). */
  fallback: ReactNode;
  children: ReactNode;
}

/** Isolates one block: a throw shows `fallback`, emits `{kind:"render"}` once, siblings survive. */
export class BlockBoundary extends Component<Props, BoundaryState> {
  override state: BoundaryState = INITIAL_BOUNDARY;
  private readonly guard = createBoundaryGuard();

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return deriveFromError(error);
  }

  static getDerivedStateFromProps(props: Props, state: BoundaryState): BoundaryState {
    return deriveFromProps(state, props.resetKey);
  }

  override componentDidCatch(error: unknown): void {
    if (this.guard.claim(this.props.resetKey)) this.props.emit({ kind: "render", blockId: this.props.blockId, error });
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
