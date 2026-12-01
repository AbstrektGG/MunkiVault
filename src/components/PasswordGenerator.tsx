"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Copy, Eye, EyeOff, RefreshCw } from "lucide-react";
import {
  CAPS, DEFAULT_SETTINGS, MISREAD, PASSPHRASE_SYMBOLS, READABLE_SYMBOLS, SEPARATORS, SETS, entropyBits, generateMany,
  maxLength, pool, strength, type GeneratorSettings, type Kind,
} from "@/lib/password";
import { READABLE_WORDS, WORDS } from "@/lib/wordlist";
import { copyText } from "@/lib/clipboard";
import { toast } from "./commands";

const STORE = "mv_generator";
const KINDS: [Kind, string, string][] = [
  ["password", "Password", "Random characters. For a password manager."],
  ["passphrase", "Passphrase", `Words from a list of ${WORDS.length.toLocaleString("en")}. Easy to read out.`],
  ["readable", "Readable", "Easy to read out. Weakest of the three: for a temporary password."],
];

function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: ReactNode }) {
  return (
    <label className="switch-row">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch" aria-hidden />
      <span><strong>{label}</strong>{hint ? <span className="muted small">{hint}</span> : null}</span>
    </label>
  );
}

function Slider({ id, label, value, min, max, onChange }: { id: string; label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="slider-head"><label htmlFor={id}>{label}</label><span className="slider-value">{value}</span></div>
      <input id={id} type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ width: "100%" }} />
    </div>
  );
}

// `onUse` puts the generator in "pick one for this form" mode: one result and a Use button.
export function PasswordGenerator({ onUse }: { onUse?: (password: string) => void }) {
  const [s, setS] = useState<GeneratorSettings>(DEFAULT_SETTINGS);
  const [results, setResults] = useState<string[]>([]);
  const [hidden, setHidden] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<GeneratorSettings> | null;
      if (saved) setS({ ...DEFAULT_SETTINGS, ...saved, password: { ...DEFAULT_SETTINGS.password, ...saved.password }, passphrase: { ...DEFAULT_SETTINGS.passphrase, ...saved.passphrase } });
    } catch { /* ignore */ }
    setReady(true);
  }, []);

  const settings = useMemo(() => (onUse ? { ...s, count: 1 } : s), [s, onUse]);
  const regenerate = useCallback(() => setResults(generateMany(settings)), [settings]);
  useEffect(() => {
    if (!ready) return;
    regenerate();
    try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { /* ignore */ }
  }, [ready, regenerate, s]);

  const setPw = (patch: Partial<GeneratorSettings["password"]>) => setS({ ...s, password: { ...s.password, ...patch } });
  const setPp = (patch: Partial<GeneratorSettings["passphrase"]>) => setS({ ...s, passphrase: { ...s.passphrase, ...patch } });
  const bits = entropyBits(settings);
  const st = strength(bits);
  const empty = settings.kind === "password" && !pool(s.password).all;
  const copy = async (text: string, label = "Password") => { if (await copyText(text)) toast(`${label} copied`); else toast("Your browser blocked the clipboard.", "error"); };
  const mask = (v: string) => (hidden ? "•".repeat(Math.min(v.length, 32)) : v);
  const pwMax = maxLength(s.password);

  return (
    <div className="generator">
      <div className="label">Kind</div>
      <div className="kind-tabs" role="tablist">
        {KINDS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={s.kind === k} onClick={() => setS({ ...s, kind: k })}>{label}</button>)}
      </div>
      <p className="help" style={{ marginTop: 4 }}>{KINDS.find(([k]) => k === s.kind)![2]}</p>

      {empty ? <div className="gen-output muted">Choose at least one kind of character.</div> : settings.count === 1 ? (
        <div className="gen-output">
          <span className="gen-value">{mask(results[0] ?? "")}</span>
          <button type="button" className="btn btn-ghost btn-icon" aria-label="Copy password" onClick={() => copy(results[0] ?? "")}><Copy size={16} /></button>
        </div>
      ) : (
        <ol className="gen-list">
          {results.map((r, i) => (
            <li key={i}><span className="gen-value">{mask(r)}</span><button type="button" className="btn btn-ghost btn-icon" aria-label={`Copy password ${i + 1}`} onClick={() => copy(r)}><Copy size={15} /></button></li>
          ))}
        </ol>
      )}
      <div className="row">
        <button type="button" className="btn btn-primary" onClick={regenerate} disabled={empty}><RefreshCw size={15} />Generate again</button>
        <button type="button" className="btn" onClick={() => setHidden(!hidden)}>{hidden ? <Eye size={15} /> : <EyeOff size={15} />}{hidden ? "Show" : "Hide"}</button>
        {settings.count > 1 ? <button type="button" className="btn" onClick={() => copy(results.join("\n"), `${results.length} passwords`)}><Copy size={15} />Copy all</button> : null}
        {onUse ? <button type="button" className="btn btn-primary" disabled={empty} onClick={() => onUse(results[0] ?? "")}>Use this password</button> : null}
      </div>

      <div className={`gen-card strength-${st.tone}`}>
        <div className="row" style={{ justifyContent: "space-between" }}><strong className="strength-label">{st.label}</strong><span className="muted small">{bits.toFixed(1)} bits</span></div>
        <div className="meter"><div style={{ width: `${Math.min(100, (bits / 128) * 100)}%` }} /></div>
        <p className="muted small">{st.crack}</p>
      </div>

      {s.kind === "password" ? (
        <div className="gen-card stack" style={{ gap: 14 }}>
          <Slider id="gen-length" label="Length" value={Math.min(s.password.length, pwMax)} min={Math.min(8, pwMax)} max={Math.min(64, pwMax)} onChange={(v) => setPw({ length: v })} />
          <div className="gen-options">
            <Switch label="Lowercase" hint="a-z" checked={s.password.lower} onChange={(v) => setPw({ lower: v })} />
            <Switch label="Uppercase" hint="A-Z" checked={s.password.upper} onChange={(v) => setPw({ upper: v })} />
            <Switch label="Digits" hint="0-9" checked={s.password.digits} onChange={(v) => setPw({ digits: v })} />
            <Switch label="Symbols" hint={<span className="mono">{SETS.symbols}</span>} checked={s.password.symbols} onChange={(v) => setPw({ symbols: v })} />
          </div>
          <hr className="gen-rule" />
          <Switch label="Skip characters that get misread" hint={<>Leaves out <span className="mono">{MISREAD.slice(0, 10)}</span> and similar.</>} checked={s.password.skipMisread} onChange={(v) => setPw({ skipMisread: v })} />
          <Switch label="Never repeat a character" hint="Slightly weaker. Caps length at the number of characters available." checked={s.password.noRepeat} onChange={(v) => setPw({ noRepeat: v })} />
          <hr className="gen-rule" />
          <div className="form-grid">
            <div>
              <label htmlFor="gen-include">Also include</label>
              <input id="gen-include" type="text" className="mono" value={s.password.include} maxLength={64} placeholder="e.g. -_" onChange={(e) => setPw({ include: e.target.value })} />
              <div className="help">Allowed, not required.</div>
            </div>
            <div>
              <label htmlFor="gen-exclude">Never use</label>
              <input id="gen-exclude" type="text" className="mono" value={s.password.exclude} maxLength={64} placeholder={"e.g. <>&'\""} onChange={(e) => setPw({ exclude: e.target.value })} />
              <div className="help">Wins over &quot;also include&quot;.</div>
            </div>
          </div>
        </div>
      ) : s.kind === "passphrase" ? (
        <div className="gen-card stack" style={{ gap: 14 }}>
          <Slider id="gen-words" label="Words" value={s.passphrase.words} min={3} max={12} onChange={(v) => setPp({ words: v })} />
          <div className="form-grid">
            <div>
              <label htmlFor="gen-sep">Separator</label>
              <select id="gen-sep" value={s.passphrase.separator} onChange={(e) => setPp({ separator: e.target.value })}>
                {SEPARATORS.map(([v, l]) => <option key={l} value={v}>{l}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="gen-caps">Capitalisation</label>
              <select id="gen-caps" value={s.passphrase.caps} onChange={(e) => setPp({ caps: e.target.value as GeneratorSettings["passphrase"]["caps"] })}>
                {CAPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
          </div>
          <Slider id="gen-digits" label="Digits on the end" value={s.passphrase.digits} min={0} max={6} onChange={(v) => setPp({ digits: v })} />
          <Switch label="Add a symbol on the end" hint={<>For policies that require one. One of <span className="mono">{PASSPHRASE_SYMBOLS}</span></>} checked={s.passphrase.symbol} onChange={(v) => setPp({ symbol: v })} />
          <p className="help">Separator and capitalisation add no strength, so they are not counted above.</p>
        </div>
      ) : (
        <div className="gen-card">
          <strong>What it builds</strong>
          <ul className="gen-builds">
            <li>Two words, {READABLE_WORDS.length} to choose from</li>
            <li>One symbol, from <span className="mono">{READABLE_SYMBOLS.split("").join(" ")}</span></li>
            <li>One number, 0 to 99</li>
            <li>Shuffled, with at least one word capitalised</li>
          </ul>
          <p className="help">Always has a capital, a digit and a symbol, so it meets most complexity rules.</p>
        </div>
      )}

      {onUse ? null : (
        <div className="gen-card">
          <Slider id="gen-count" label="How many at once" value={s.count} min={1} max={20} onChange={(v) => setS({ ...s, count: v })} />
          <p className="help">Each one is drawn independently.</p>
        </div>
      )}
      <p className="help">Generated in your browser and never sent anywhere. Strength assumes a fast offline attack of ten billion guesses a second.</p>
    </div>
  );
}
