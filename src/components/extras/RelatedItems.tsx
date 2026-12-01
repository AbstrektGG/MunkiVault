"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Link2, X } from "lucide-react";
import { addRelationAction, removeRelationAction, searchEntriesAction } from "@/app/extras-actions";
import { ENTITIES, isKind } from "@/lib/entities";
import { EntryIcon } from "../icons";
import { toast } from "../commands";

type Rel = { relationId: string; kind: string; entityId: string; name: string; icon: string; note: string | null };
type Hit = { kind: string; entityId: string; name: string; icon: string };

export function RelatedItems({ orgId, kind, id, related, canEdit }: { orgId: string; kind: string; id: string; related: Rel[]; canEdit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!open || q.trim().length < 1) { setHits([]); return; }
    const t = setTimeout(async () => setHits(await searchEntriesAction(orgId, q)), 200);
    return () => clearTimeout(t);
  }, [q, open, orgId]);

  const typeLabel = (k: string) => (isKind(k) ? ENTITIES[k].singular : k);
  return (
    <section className="card">
      <div className="card-head">
        <h2>Related</h2>
        {canEdit ? <button type="button" className="btn btn-sm" onClick={() => setOpen(!open)}><Link2 size={14} />Link an entry</button> : null}
      </div>
      {open ? (
        <div className="card-body related-picker">
          <div className="row">
            <input type="search" autoFocus placeholder="Search this organization" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search entries to link" style={{ flex: 2 }} />
            <input type="text" placeholder="Note (optional), for example 'behind this firewall'" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} aria-label="Link note" style={{ flex: 2 }} />
          </div>
          {hits.length ? (
            <ul className="related-hits">
              {hits.filter((h) => !(h.kind === kind && h.entityId === id) && !related.some((r) => r.kind === h.kind && r.entityId === h.entityId)).map((h) => (
                <li key={`${h.kind}-${h.entityId}`}>
                  <button type="button" onClick={async () => {
                    const r = await addRelationAction(orgId, kind, id, h.kind, h.entityId, note);
                    if (r.error) toast(r.error, "error"); else { setQ(""); setNote(""); setOpen(false); router.refresh(); }
                  }}><EntryIcon icon={h.icon} size={15} /><span>{h.name}</span><span className="muted small">{typeLabel(h.kind)}</span></button>
                </li>
              ))}
            </ul>
          ) : q ? <p className="help">No matches.</p> : null}
        </div>
      ) : null}
      {related.length ? (
        <table><tbody>{related.map((r) => (
          <tr key={r.relationId}>
            <td className="primary"><Link href={`/orgs/${orgId}/${r.kind}/${r.entityId}`} className="with-icon"><EntryIcon icon={r.icon} />{r.name}</Link>{r.note ? <div className="muted small">{r.note}</div> : null}</td>
            <td className="muted small">{typeLabel(r.kind)}</td>
            <td style={{ textAlign: "right" }}>{canEdit ? (
              <button type="button" className="btn btn-ghost btn-icon" aria-label={`Unlink ${r.name}`} title="Unlink"
                onClick={async () => { const x = await removeRelationAction(orgId, kind, id, r.relationId); if (x.error) toast(x.error, "error"); else router.refresh(); }}><X size={14} /></button>
            ) : null}</td>
          </tr>
        ))}</tbody></table>
      ) : !open ? <div className="card-body muted">Nothing linked yet.{canEdit ? " Link related systems, credentials, documents or contacts." : ""}</div> : null}
    </section>
  );
}
