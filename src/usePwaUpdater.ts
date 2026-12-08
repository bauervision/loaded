import { useCallback, useEffect, useRef, useState } from "react";

const CHECK_INTERVAL_MS = 15 * 60_000;

export type PwaUpdater = {
  needRefresh: boolean;
  checking: boolean;
  statusMessage: string | null;
  checkNow: () => Promise<void>;
  applyUpdate: () => void;
  dismiss: () => void;
};

/**
 * Registers /sw.js in production (never in dev) and surfaces an instant
 * "Update ready" prompt whenever a new build installs. Also checks on
 * foreground return, reconnect, periodic interval, and manual pull-to-refresh.
 */
export function usePwaUpdater(): PwaUpdater {
  const regRef = useRef<ServiceWorkerRegistration | null>(null);
  const reloadingRef = useRef(false);
  const [needRefresh, setNeedRefresh] = useState(false);
  const [checking, setChecking] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const statusTimer = useRef<number | null>(null);

  const flashStatus = useCallback((text: string) => {
    setStatusMessage(text);
    if (statusTimer.current !== null) window.clearTimeout(statusTimer.current);
    statusTimer.current = window.setTimeout(() => {
      setStatusMessage(null);
      statusTimer.current = null;
    }, 2200);
  }, []);

  const checkSilently = useCallback(async () => {
    const reg = regRef.current;
    if (!reg || (typeof navigator !== "undefined" && !navigator.onLine)) return;
    try {
      await reg.update();
      if (reg.waiting) setNeedRefresh(true);
    } catch {
      /* Offline or transient network error; ignore silently. */
    }
  }, []);

  useEffect(() => {
    if (
      !import.meta.env.PROD ||
      typeof navigator === "undefined" ||
      !("serviceWorker" in navigator)
    ) {
      return;
    }

    let disposed = false;

    const watchInstalling = (worker: ServiceWorker) => {
      worker.addEventListener("statechange", () => {
        if (
          !disposed &&
          worker.state === "installed" &&
          navigator.serviceWorker.controller
        ) {
          setNeedRefresh(true);
        }
      });
    };

    const onControllerChange = () => {
      if (reloadingRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener(
      "controllerchange",
      onControllerChange,
    );

    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((reg) => {
        if (disposed) return;
        regRef.current = reg;
        if (reg.waiting) setNeedRefresh(true);
        if (reg.installing) watchInstalling(reg.installing);
        reg.addEventListener("updatefound", () => {
          if (reg.installing) watchInstalling(reg.installing);
        });
      })
      .catch(() => {
        /* Service worker unavailable in restricted contexts. */
      });

    const onForeground = () => {
      if (document.visibilityState === "visible") void checkSilently();
    };
    const onOnline = () => void checkSilently();
    const interval = window.setInterval(
      () => void checkSilently(),
      CHECK_INTERVAL_MS,
    );

    document.addEventListener("visibilitychange", onForeground);
    window.addEventListener("focus", onOnline);
    window.addEventListener("online", onOnline);

    return () => {
      disposed = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onForeground);
      window.removeEventListener("focus", onOnline);
      window.removeEventListener("online", onOnline);
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        onControllerChange,
      );
      if (statusTimer.current !== null)
        window.clearTimeout(statusTimer.current);
    };
  }, [checkSilently]);

  const applyUpdate = useCallback(() => {
    const waiting = regRef.current?.waiting;
    if (waiting) {
      waiting.postMessage({ type: "SKIP_WAITING" });
    } else {
      window.location.reload();
    }
  }, []);

  const checkNow = useCallback(async () => {
    if (needRefresh) {
      applyUpdate();
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      flashStatus("Offline — connect to check for updates");
      return;
    }
    setChecking(true);
    try {
      const reg = regRef.current;
      if (reg) {
        await reg.update();
        if (reg.waiting) {
          setNeedRefresh(true);
          return;
        }
        if (reg.installing) {
          flashStatus("Downloading update…");
          return;
        }
      }
      flashStatus("Up to date");
    } catch {
      flashStatus("Could not check for updates");
    } finally {
      setChecking(false);
    }
  }, [applyUpdate, flashStatus, needRefresh]);

  const dismiss = useCallback(() => setNeedRefresh(false), []);

  return {
    needRefresh,
    checking,
    statusMessage,
    checkNow,
    applyUpdate,
    dismiss,
  };
}
