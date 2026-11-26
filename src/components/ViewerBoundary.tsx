import { Component, type ReactNode } from "react";
import type { DeviceKind } from "./DeviceSculpture";
import { ViewerFallback } from "./ViewerFallback";

// Keep device controls usable even when the lazy 3D module cannot be downloaded.
export class ViewerBoundary extends Component<
  { kind: DeviceKind; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <ViewerFallback
        kind={this.props.kind}
        message="The 3D viewer could not load. Device controls remain available. Check your connection and reload this page to retry."
      />
    );
  }
}
