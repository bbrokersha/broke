import { capabilityLabels, stateLabels, type Device } from "@/types/device";
const hex = (n: number | null) =>
  n === null
    ? "Not reported"
    : `0x${n.toString(16).padStart(4, "0").toUpperCase()}`;
export function DeviceDetails({
  device,
  showCapabilities = true,
}: {
  device: Device;
  showCapabilities?: boolean;
}) {
  return (
    <details className="device-details">
      <summary>Device information & available controls</summary>
      <dl>
        <div>
          <dt>Source</dt>
          <dd>
            {device.source === "webhid"
              ? "Browser HID permission"
              : "Browser audio output"}
          </dd>
        </div>
        {device.source === "webhid" && (
          <>
            <div>
              <dt>Vendor ID</dt>
              <dd>{hex(device.vendorId)}</dd>
            </div>
            <div>
              <dt>Product ID</dt>
              <dd>{hex(device.productId)}</dd>
            </div>
          </>
        )}
        <div>
          <dt>Connection</dt>
          <dd>{device.connection ?? "Not reported by browser"}</dd>
        </div>
      </dl>
      {showCapabilities &&
        (device.capabilities.length ? (
          <ul>
            {device.capabilities.map((c) => (
              <li key={c.kind}>
                <strong>{capabilityLabels[c.kind]}</strong>
                <span>{stateLabels[c.state]}</span>
                <p>{c.reason}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="control-note">
            No verified hardware controls are available for this device yet.
          </p>
        ))}
    </details>
  );
}
