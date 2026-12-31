import { Component, type ReactNode } from "react";
import {
  deriveFromError,
  deriveFromProps,
  INITIAL_BOUNDARY,
  retried,
  type BoundaryState,
} from "./boundary-state.ts";

interface Props {
  /** A new value gives a failed subtree another chance: a block's is the document version. */
  resetKey: unknown;
  /** Called from `componentDidCatch`. Deduplication is the renderer's job (one guard for both trees). */
  onCatch(error: unknown): void;
  /**
   * Shown instead of the block after it threw (a `render-error` Fallback). As a function it is told what was thrown,
   * and how to try the block again (the same function until then).
   */
  fallback: ReactNode | ((error: unknown, retry: () => void) => ReactNode);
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

  private readonly retry = (): void => this.setState(retried);

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const { fallback } = this.props;
    return typeof fallback === "function" ? fallback(this.state.error, this.retry) : fallback;
  }
}
