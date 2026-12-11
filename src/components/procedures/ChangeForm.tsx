"use client";

import Link from "next/link";
import { useState } from "react";
import { saveChangeAction } from "@/app/procedures-actions";
import { CHANGE_CATEGORIES, CHANGE_RISKS } from "@/lib/procedures";
import { MarkdownEditor } from "../MarkdownEditor";
import { ActionForm, Submit } from "../ui";

type Props = {
  orgId: string;
  change?: {
    id: string; title: string; category: string; risk: string; ownerId: string | null; requestedBy: string | null;
    start: string; end: string; assetIds: string[]; description: string | null; plan: string | null; rollback: string | null; outcome: string | null; status: string;
  };
  systems: { id: string; name: string }[];
  people: { id: string; name: string }[];
  me: string;
  cancelHref: string;
};

export function ChangeForm({ orgId, change, systems, people, me, cancelHref }: Props) {
  const [filter, setFilter] = useState("");
  const shown = systems.filter((s) => !filter || s.name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <ActionForm action={saveChangeAction.bind(null, change?.id ?? null, orgId)} className="card card-body">
      {change?.status === "approved" && change.category !== "standard" ? (
        <p className="alert alert-ok" style={{ marginBottom: 14 }}>This change is approved. Changing the plan, rollback, schedule or systems sends it back for approval.</p>
      ) : null}
      <div className="form-grid">
        <div className="wide"><label htmlFor="title">Title *</label><input id="title" name="title" type="text" required maxLength={200} defaultValue={change?.title} placeholder="Upgrade FortiGate firmware to 7.4.5" /></div>
        <div>
          <label htmlFor="category">Category</label>
          <select id="category" name="category" defaultValue={change?.category ?? "normal"}>{CHANGE_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </div>
        <div>
          <label htmlFor="risk">Risk</label>
          <select id="risk" name="risk" defaultValue={change?.risk ?? "medium"}>{CHANGE_RISKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </div>
        <div>
          <label htmlFor="ownerId">Change owner</label>
          <select id="ownerId" name="ownerId" defaultValue={change?.ownerId ?? me}>
            <option value="">None</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div><label htmlFor="requestedBy">Requested by</label><input id="requestedBy" name="requestedBy" type="text" maxLength={200} defaultValue={change?.requestedBy ?? ""} placeholder="Customer contact or ticket number" /></div>
        <div><label htmlFor="scheduledStart">Scheduled start</label><input id="scheduledStart" name="scheduledStart" type="datetime-local" defaultValue={change?.start ?? ""} /></div>
        <div><label htmlFor="scheduledEnd">Scheduled end</label><input id="scheduledEnd" name="scheduledEnd" type="datetime-local" defaultValue={change?.end ?? ""} /></div>
        <div className="wide">
          <label>Affected systems</label>
          {systems.length ? (
            <div className="system-pick">
              {systems.length > 8 ? <input type="search" placeholder="Filter systems" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter systems" /> : null}
              <div className="member-grid">
                {systems.map((s) => (
                  <label key={s.id} className="check" hidden={!shown.includes(s)}>
                    <input type="checkbox" name="assetIds" value={s.id} defaultChecked={change?.assetIds.includes(s.id)} />{s.name}
                  </label>
                ))}
              </div>
            </div>
          ) : <p className="help">This organization has no systems yet.</p>}
        </div>
        <div className="wide"><label htmlFor="description">Description and reason</label><MarkdownEditor name="description" defaultValue={change?.description ?? ""} rows={5} orgId={orgId} /></div>
        <div className="wide"><label htmlFor="plan">Implementation plan</label><MarkdownEditor name="plan" defaultValue={change?.plan ?? ""} rows={6} orgId={orgId} /></div>
        <div className="wide"><label htmlFor="rollback">Rollback plan</label><MarkdownEditor name="rollback" defaultValue={change?.rollback ?? ""} rows={4} orgId={orgId} /></div>
        {change ? <div className="wide"><label htmlFor="outcome">Outcome and notes</label><MarkdownEditor name="outcome" defaultValue={change?.outcome ?? ""} rows={4} orgId={orgId} /></div> : null}
      </div>
      <div className="form-foot"><Submit>{change ? "Save change" : "Create change"}</Submit><Link href={cancelHref} className="btn btn-ghost">Cancel</Link></div>
    </ActionForm>
  );
}
