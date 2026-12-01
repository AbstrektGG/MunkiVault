"use client";

import { useEffect, useState } from "react";

// Formats a timestamp in the viewer's own timezone. It renders only in the browser, so the server
// (which may run in another timezone, such as UTC in Docker) never produces different text.
export function LocalTime({ iso, withTime = true }: { iso: string; withTime?: boolean }) {
  const [text, setText] = useState("");
  useEffect(() => {
    setText(new Date(iso).toLocaleString("en-GB", withTime
      ? { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }
      : { day: "2-digit", month: "short", year: "numeric" }));
  }, [iso, withTime]);
  return <time dateTime={iso}>{text}</time>;
}
