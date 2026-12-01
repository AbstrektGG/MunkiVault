"use client";

import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { COOKIE_PATH } from "@/lib/base-path";

type Theme = "light" | "dark" | "system";
const OPTIONS: [Theme, string, typeof Sun][] = [["light", "Light", Sun], ["dark", "Dark", Moon], ["system", "System", Monitor]];

// Light, dark or follow the operating system. Stored in a cookie so the server renders the right theme.
export function ThemeSwitch({ compact = false }: { compact?: boolean }) {
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => {
    const t = document.documentElement.dataset.theme;
    setTheme(t === "light" || t === "dark" ? t : "system");
  }, []);
  const choose = (t: Theme) => {
    setTheme(t);
    if (t === "system") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
    document.cookie = `mv_theme=${t}; path=${COOKIE_PATH}; max-age=31536000; samesite=lax`;
  };
  return (
    <div className={`theme-switch${compact ? " compact" : ""}`} role="radiogroup" aria-label="Theme">
      {OPTIONS.map(([value, label, Icon]) => (
        <button key={value} type="button" role="radio" aria-checked={theme === value} title={`${label} theme`} onClick={() => choose(value)}>
          <Icon size={14} />{compact ? <span className="sr-only">{label}</span> : <span>{label}</span>}
        </button>
      ))}
    </div>
  );
}
