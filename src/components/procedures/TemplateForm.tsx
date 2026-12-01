"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { saveTemplateAction } from "@/app/procedures-actions";
import { ActionForm, Submit } from "../ui";

type Step = { id: string; text: string; notes?: string };
const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()).slice(2));

export function TemplateForm({ template }: { template?: { id: string; name: string; description: string | null; steps: Step[] } }) {
  const [steps, setSteps] = useState<Step[]>(template?.steps.length ? template.steps : [{ id: newId(), text: "" }]);
  const update = (i: number, patch: Partial<Step>) => setSteps(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: number) => { const n = [...steps]; [n[i], n[i + d]] = [n[i + d], n[i]]; setSteps(n); };
  // Pasting several lines into a step splits them into separate steps.
  const onPaste = (i: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const lines = e.clipboardData.getData("text").split(/\r?\n/).map((l) => l.replace(/^\s*([-*\d.)\]]+\s*)?(\[\s?\]\s*)?/, "").trim()).filter(Boolean);
    if (lines.length < 2) return;
    e.preventDefault();
    const n = [...steps];
    n.splice(i, steps[i].text ? 0 : 1, ...lines.map((text) => ({ id: newId(), text })));
    setSteps(n);
  };
  return (
    <ActionForm action={saveTemplateAction.bind(null, template?.id ?? null)} className="card card-body">
      <input type="hidden" name="steps" value={JSON.stringify(steps)} />
      <div className="form-grid">
        <div><label htmlFor="name">Name *</label><input id="name" name="name" type="text" required maxLength={150} defaultValue={template?.name} placeholder="New starter setup" /></div>
        <div><label htmlFor="description">Description</label><input id="description" name="description" type="text" maxLength={300} defaultValue={template?.description ?? ""} /></div>
      </div>
      <div style={{ marginTop: 16 }}>
        <div className="label">Steps</div>
        <p className="help" style={{ marginTop: 0, marginBottom: 8 }}>Tip: paste a list of lines into a step to add them all at once.</p>
        <ol className="step-editor">
          {steps.map((s, i) => (
            <li key={s.id}>
              <span className="step-no">{i + 1}</span>
              <div className="grow-col">
                <input type="text" value={s.text} onChange={(e) => update(i, { text: e.target.value })} onPaste={(e) => onPaste(i, e)}
                  placeholder="What needs doing" aria-label={`Step ${i + 1}`} maxLength={500} />
                <input type="text" value={s.notes ?? ""} onChange={(e) => update(i, { notes: e.target.value })} className="step-notes"
                  placeholder="Notes or how-to (optional)" aria-label={`Notes for step ${i + 1}`} maxLength={2000} />
              </div>
              <div className="row" style={{ gap: 2 }}>
                <button type="button" className="btn btn-ghost btn-icon" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp size={14} /></button>
                <button type="button" className="btn btn-ghost btn-icon" disabled={i === steps.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown size={14} /></button>
                <button type="button" className="btn btn-ghost btn-icon" disabled={steps.length === 1} onClick={() => setSteps(steps.filter((_, j) => j !== i))} aria-label="Remove step"><X size={14} /></button>
              </div>
            </li>
          ))}
        </ol>
        <button type="button" className="btn btn-sm" onClick={() => setSteps([...steps, { id: newId(), text: "" }])}><Plus size={14} />Add step</button>
      </div>
      <div className="form-foot"><Submit>{template ? "Save template" : "Create template"}</Submit><Link href="/checklists" className="btn btn-ghost">Cancel</Link></div>
    </ActionForm>
  );
}
