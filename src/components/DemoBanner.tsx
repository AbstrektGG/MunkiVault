"use client";

import { useEffect, useState } from "react";

const TIMER_FROM_MS = 10 * 60_000;

/** The wording for the time left: rounded up to 5 minutes while there is plenty, a running timer for the last 10. */
export function demoTimeLeft(ms: number): { text: string; urgent: boolean; over: boolean } {
  if (ms <= 0) return { text: "", urgent: true, over: true };
  if (ms <= TIMER_FROM_MS) {
    const s = Math.ceil(ms / 1000);
    return { text: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`, urgent: true, over: false };
  }
  const mins = Math.ceil(ms / 60_000 / 5) * 5;
  return { text: `about ${mins} minutes`, urgent: false, over: false };
}

// The demo's notice, with the time left before the vault is wiped (lib/demo.ts). It counts down in the
// browser: in 5 minute steps, then as a timer for the last 10 minutes, in the warning colour.
//
// Counts from the time left as the server worked it out, so the first render matches the server's HTML
// and a browser whose clock is wrong still shows the right time.
export function DemoBanner({ msLeft }: { msLeft: number }) {
  const [ms, setMs] = useState(msLeft);
  useEffect(() => {
    const end = Date.now() + msLeft;
    const tick = () => setMs(end - Date.now());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [msLeft]);
  const left = demoTimeLeft(ms);
  return (
    <div className={`notice-bar ${left.urgent ? "warn" : "info"}`} role="status" aria-live={left.over ? "polite" : "off"}>
      <span>
        <strong>Demo.</strong> Everything here is made up, and shared with everyone on your team who opens it.{" "}
        {left.over
          ? "Its hour is up: it is being wiped and filled again now."
          : left.urgent
            ? <>It is wiped and filled again in <strong className="mono">{left.text}</strong>.</>
            : `It is wiped and filled again in ${left.text}.`}
      </span>
      {left.over ? <button type="button" className="btn btn-sm" onClick={() => window.location.reload()}>Reload for a fresh hour</button> : null}
    </div>
  );
}
