// A throw from an adapter (docs/design/v1/m6.md 3.1): report it, then hand the error to the block boundary, which
// shows the fallback and sends `onError` with `kind: "render"`.
import { Component, type ReactNode } from "react";
import { ThrowsToBlockContext } from "../../lazy/use-lazy-part.ts";

interface Props {
  onThrow(): void;
  children: ReactNode;
}

interface State {
  thrown: { error: unknown } | undefined;
  rethrow: boolean;
}

export class AdapterBoundary extends Component<Props, State> {
  override state: State = { thrown: undefined, rethrow: false };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { thrown: { error } };
  }

  override componentDidCatch(): void {
    this.props.onThrow();
    // A boundary does not catch its own render errors, so this reaches the block boundary.
    this.setState({ rethrow: true });
  }

  override render(): ReactNode {
    if (this.state.thrown === undefined)
      return (
        <ThrowsToBlockContext.Provider value>{this.props.children}</ThrowsToBlockContext.Provider>
      );
    if (this.state.rethrow) throw this.state.thrown.error;
    return null;
  }
}
