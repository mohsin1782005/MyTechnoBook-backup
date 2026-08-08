"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";

/**
 * Ticks every second using the browser's own local timezone (Intl.DateTimeFormat with
 * no explicit timeZone picks it up automatically) - a cashier in Harare and someone
 * testing in Karachi each see their own local time with no configuration.
 *
 * Starts at null and only sets the real time inside an effect: reading `new Date()`
 * during render would differ between the server render and the client's first paint
 * and trigger a hydration mismatch, the same reasoning as useSession.
 */
export default function LiveClock({ className = "" }: { className?: string }) {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    (async () => {
      setNow(new Date());
    })();
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  if (!now) return null;

  const formatted = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(now);

  return (
    // tabular-nums + shrink-0: every rendered digit takes the same width, so the
    // string's total rendered width is constant frame to frame - without it, a
    // proportional font renders "1" narrower than "8" etc, so the ticking seconds
    // shift this element's width by a pixel or two every second. Harmless in
    // isolation, but wherever this sits inside a `flex-wrap` row (POS's header
    // button row, both dashboards' headers), that per-second jitter cascades into
    // every button after it reflowing/shifting position once a second.
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm tabular-nums text-muted-text ${className}`}
    >
      <Clock className="h-4 w-4 text-teal" />
      {formatted}
    </span>
  );
}
