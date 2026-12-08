import type { PwaUpdater } from "./usePwaUpdater";

export function PwaUpdateBar({ updater }: { updater: PwaUpdater }) {
  if (!updater.needRefresh && !updater.checking && !updater.statusMessage)
    return null;

  if (updater.needRefresh) {
    return (
      <div
        className="update-banner"
        role="region"
        aria-label="App update"
        aria-live="polite"
      >
        <div className="update-banner-text">
          <strong>Update ready</strong>
          <small>A newer version of LOADED is available.</small>
        </div>
        <button
          type="button"
          className="primary small"
          onClick={updater.applyUpdate}
        >
          Update now
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Dismiss update"
          onClick={updater.dismiss}
        >
          ✕
        </button>
      </div>
    );
  }

  return (
    <div className="update-status-pill" aria-live="polite">
      {updater.checking ? "Checking for updates…" : updater.statusMessage}
    </div>
  );
}
