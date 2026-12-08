import { useEffect, useState } from "react";
import { localWeekday, type Weekday } from "./plan";

/**
 * Today's weekday in the device's local time zone. Re-evaluates at local
 * midnight and whenever the app becomes visible again (PWA resume).
 */
export function useLocalDay(): Weekday {
  const [day, setDay] = useState(() => localWeekday(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      const now = new Date();
      setDay(localWeekday(now));
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      clearTimeout(timer);
      // Small margin so the new day has definitely started.
      timer = setTimeout(refresh, midnight.getTime() - now.getTime() + 500);
    };
    refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return day;
}
