import { DeviceSculpture, type DeviceKind } from "./DeviceSculpture";

// Static illustration shown when the 3D viewer cannot run, so the page never
// loses its device image. The message keeps the failure visible and honest.
export function ViewerFallback({
  kind,
  message,
}: {
  kind: DeviceKind;
  message: string;
}) {
  return (
    <div className="viewer-fallback" data-fallback={kind}>
      <div className="viewer-fallback-art">
        <DeviceSculpture kind={kind} />
      </div>
      <p className="viewer-message" role="alert">
        {message}
      </p>
    </div>
  );
}
