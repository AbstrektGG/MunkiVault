"use client";

import { useState } from "react";
import { MessageSquare } from "lucide-react";
import type { ChecklistRunStep } from "@/db/schema";
import { updateStepAction } from "@/app/procedures-actions";
import { toast } from "../commands";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

export function RunSteps({ runId, initial, canEdit }: { runId: string; initial: ChecklistRunStep[]; canEdit: boolean }) {
  const [steps, setSteps] = useState(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const done = steps.filter((s) => s.done).length;

  async function patch(step: ChecklistRunStep, p: { done?: boolean; comment?: string }) {
    const before = steps;
    if (p.done !== undefined) setSteps(steps.map((s) => (s.id === step.id ? { ...s, done: p.done! } : s)));
    const r = await updateStepAction(runId, step.id, p);
    if (r.steps) setSteps(r.steps); else { setSteps(before); toast(r.error ?? "Could not save.", "error"); }
  }

  return (
    <div>
      <div className="progress" aria-label={`${done} of ${steps.length} steps done`}>
        <div style={{ width: `${steps.length ? (done / steps.length) * 100 : 0}%` }} />
      </div>
      <p className="muted small" style={{ margin: "6px 0 10px" }}>{done} of {steps.length} steps done</p>
      <ol className="run-steps">
        {steps.map((s, i) => (
          <li key={s.id} className={s.done ? "done" : undefined}>
            <label className="check">
              <input type="checkbox" checked={s.done} disabled={!canEdit} onChange={(e) => patch(s, { done: e.target.checked })} aria-label={`Step ${i + 1}: ${s.text}`} />
              <span className="step-text">{s.text}</span>
            </label>
            {s.notes ? <div className="muted small step-detail">{s.notes}</div> : null}
            {s.done && s.doneByName ? <div className="muted small step-detail">Done by {s.doneByName}, {when(s.doneAt)}</div> : null}
            {editing === s.id ? (
              <form className="step-detail row" onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get("comment") ?? ""); setEditing(null); void patch(s, { comment: v }); }}>
                <input name="comment" type="text" defaultValue={s.comment ?? ""} autoFocus maxLength={2000} placeholder="Comment" style={{ flex: 1 }} aria-label="Comment" />
                <button type="submit" className="btn btn-sm">Save</button>
              </form>
            ) : s.comment ? (
              <div className="step-detail step-comment"><MessageSquare size={12} />{s.comment}{canEdit ? <button type="button" className="link-btn" onClick={() => setEditing(s.id)}>edit</button> : null}</div>
            ) : canEdit ? <button type="button" className="link-btn step-detail" onClick={() => setEditing(s.id)}>Add comment</button> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
