import { useCallback, useEffect, useState } from "react";

type WakeLockSentinelLike = {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: "release", listener: () => void) => void;
  removeEventListener: (type: "release", listener: () => void) => void;
};

type NavigatorWithWakeLock = Navigator & {
  wakeLock?: {
    request: (type: "screen") => Promise<WakeLockSentinelLike>;
  };
};

export type WakeLockStatus = "active" | "idle" | "unsupported";

/**
 * Keeps the screen awake while a workout is actively running using the
 * Screen Wake Lock API, re-acquiring automatically when the tab returns
 * to the foreground and releasing cleanly on unmount or stop.
 */
export function useScreenWakeLock(enabled: boolean): WakeLockStatus {
  const supported =
    typeof navigator !== "undefined" &&
    "wakeLock" in navigator &&
    typeof (navigator as NavigatorWithWakeLock).wakeLock?.request ===
      "function";
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    if (!supported || !enabled) {
      return;
    }
    let disposed = false;
    let sentinel: WakeLockSentinelLike | null = null;
    const handleRelease = () => {
      if (!disposed) setLocked(false);
    };

    const acquire = async () => {
      if (disposed || document.visibilityState !== "visible") return;
      try {
        const next = await (
          navigator as NavigatorWithWakeLock
        ).wakeLock!.request("screen");
        if (disposed) {
          void next.release().catch(() => {});
          return;
        }
        sentinel = next;
        sentinel.addEventListener("release", handleRelease);
        setLocked(true);
      } catch {
        if (!disposed) setLocked(false);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void acquire();
      }
    };

    void acquire();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (sentinel) {
        sentinel.removeEventListener("release", handleRelease);
        void sentinel.release().catch(() => {});
      }
      setLocked(false);
    };
  }, [enabled, supported]);

  if (!supported) return "unsupported";
  return enabled && locked ? "active" : "idle";
}

/**
 * Optional native Browser Fullscreen toggle (on top of the full-viewport
 * stage) so the user can hide browser chrome with one tap when supported.
 */
export function useBrowserFullscreen() {
  const supported =
    typeof document !== "undefined" &&
    Boolean(document.fullscreenEnabled) &&
    typeof document.documentElement?.requestFullscreen === "function";

  const [isFullscreen, setIsFullscreen] = useState(
    () =>
      typeof document !== "undefined" && Boolean(document.fullscreenElement),
  );

  useEffect(() => {
    if (!supported) return;
    const sync = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [supported]);

  const toggle = useCallback(async () => {
    if (!supported) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      /* Browser refused or exited fullscreen; ignore gracefully. */
    }
  }, [supported]);

  useEffect(() => {
    return () => {
      if (typeof document !== "undefined" && document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  return { supported, isFullscreen, toggle };
}
