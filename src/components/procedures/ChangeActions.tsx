"use client";

import { transitionChangeAction } from "@/app/procedures-actions";
import type { Transition } from "@/lib/procedures";
import { ActionForm, Submit } from "../ui";

// Status buttons for a change. Steps that take a comment (approve, reject, complete...) open a small form.
export function ChangeActions({ changeId, options }: { changeId: string; options: (Transition & { blocked?: string })[] }) {
  if (!options.length) return null;
  return (
    <div className="change-actions">
      {options.map((t) => {
        const cls = `btn btn-sm ${t.tone === "primary" ? "btn-primary" : t.tone === "danger" ? "btn-danger" : ""}`;
        if (t.blocked) return <button key={t.to} type="button" className={cls} disabled title={t.blocked}>{t.label}</button>;
        return t.comment ? (
          <details key={t.to} className="menu">
            <summary className={cls}>{t.label}</summary>
            <div className="menu-panel change-comment">
              <ActionForm action={transitionChangeAction.bind(null, changeId, t.to)}>
                <label htmlFor={`c-${t.to}`}>{t.approval ? "Comment for the requester" : "Comment (optional)"}</label>
                <textarea id={`c-${t.to}`} name="comment" rows={3} maxLength={2000} />
                <div style={{ marginTop: 8 }}><Submit className={cls}>{t.label}</Submit></div>
              </ActionForm>
            </div>
          </details>
        ) : (
          <ActionForm key={t.to} action={transitionChangeAction.bind(null, changeId, t.to)}><Submit className={cls}>{t.label}</Submit></ActionForm>
        );
      })}
    </div>
  );
}
