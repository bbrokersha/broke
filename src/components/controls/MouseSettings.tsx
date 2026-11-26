export function MouseSettings() {
  return (
    <section className="input-check" aria-label="Mouse settings">
      <h2>Hardware settings</h2>
      <p className="control-note">
        Polling-rate, DPI and basic button controls appear separately for
        supported MAYA X interfaces. Macros and keyboard shortcuts are not
        editable. Browser permission alone does not enable these controls.
      </p>
      <details className="device-details">
        <summary>Using a LAMZU MAYA X?</summary>
        <p className="control-note">
          LAMZU lists MAYA X as compatible with its Aurora configurator. Choose
          your exact model on the manufacturer's site. Settings and permissions
          there are separate from BROKE; macOS configuration is not confirmed
          here.
        </p>
        <a
          className="back-button"
          href="https://lamzu.com/pages/download"
          target="_blank"
          rel="noopener noreferrer"
        >
          Open LAMZU configuration options ↗
        </a>
      </details>
    </section>
  );
}
