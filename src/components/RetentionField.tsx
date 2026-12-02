"use client";

import { useState } from "react";

// A number with an "off" switch: off means no limit.
export function RetentionField({ name, label, unit, value, fallback, max, offLabel, help }: {
  name: string; label: string; unit: string; value: number | null; fallback: number; max: number; offLabel: string; help: string;
}) {
  const [off, setOff] = useState(value === null);
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      <div className="input-row" style={{ alignItems: "center" }}>
        <input id={name} name={name} type="number" min={1} max={max} defaultValue={value ?? fallback} disabled={off} required={!off} style={{ maxWidth: 140 }} />
        <span className="muted">{unit}</span>
      </div>
      <label className="check" style={{ marginTop: 6 }}>
        <input type="checkbox" name={`${name}Off`} checked={off} onChange={(e) => setOff(e.target.checked)} />{offLabel}
      </label>
      <div className="help">{help}</div>
    </div>
  );
}
