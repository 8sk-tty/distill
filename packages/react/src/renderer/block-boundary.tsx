import { Component, type ReactNode } from "react";
import {
  deriveFromError,
  deriveFromProps,
  INITIAL_BOUNDARY,
  type BoundaryState,
} from "./boundary-state.ts";

interface Props {
  /** A new value gives a failed subtree another chance: a block's is the document version. */
  resetKey: unknown;
  /** Called from `componentDidCatch`. Deduplication is the renderer's job (one guard for both trees). */
  onCatch(error: unknown): void;
  /** Shown instead of the block after it threw (a `render-error` Fallback). */
  fallback: ReactNode;
  children: ReactNode;
}

/**
 * Isolates one block: a throw shows `fallback` and reports it, siblings survive.
 *
 * Browser only: React runs no error boundaries during server rendering, so a block that throws
 * while rendering on the server fails the whole server render (accepted, core #8). Isolation
 * starts once the tree renders on the client.
 */
export class BlockBoundary extends Component<Props, BoundaryState> {
  override state: BoundaryState = INITIAL_BOUNDARY;

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return deriveFromError(error);
  }

  static getDerivedStateFromProps(props: Props, state: BoundaryState): BoundaryState {
    return deriveFromProps(state, props.resetKey);
  }

  override componentDidCatch(error: unknown): void {
    this.props.onCatch(error);
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
