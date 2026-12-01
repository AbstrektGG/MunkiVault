import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Pencil, Trash2 } from "lucide-react";
import { db } from "@/db";
import { assets, auditLog, changes, users } from "@/db/schema";
import { deleteChangeAction } from "@/app/procedures-actions";
import { has, isUuid, requireOrg } from "@/lib/access";
import { CHANGE_CATEGORIES, CHANGE_RISKS, CHANGE_STATUSES, changeRef, transitions, type ChangeStatus } from "@/lib/procedures";
import { fmtDateTime } from "@/lib/format";
import { ChangeActions } from "@/components/procedures/ChangeActions";
import { Markdown } from "@/components/Markdown";
import { EntryIcon } from "@/components/icons";
import { ConfirmButton } from "@/components/ui";
import { PageHead } from "@/components/server";

const label = (list: readonly (readonly [string, string])[], v: string) => list.find(([k]) => k === v)?.[1] ?? v;
const STATUS_WORDS: Record<string, string> = { draft: "Draft", submitted: "Submitted", approved: "Approved", rejected: "Rejected", in_progress: "In progress", completed: "Completed", failed: "Failed", rolled_back: "Rolled back", cancelled: "Cancelled" };

export default async function ChangePage({ params }: { params: Promise<{ changeId: string }> }) {
  const { changeId } = await params;
  if (!isUuid(changeId)) notFound();
  const [c] = await db.select().from(changes).where(eq(changes.id, changeId)).limit(1);
  if (!c) notFound();
  const { org, perms, user } = await requireOrg(c.orgId);
  const ids = [c.ownerId, c.approverId, c.createdBy].filter((x): x is string => Boolean(x));
  const [people, systems, history] = await Promise.all([
    ids.length ? db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids)) : Promise.resolve([]),
    c.assetIds.length ? db.select({ id: assets.id, name: assets.name, type: assets.type, hostname: assets.hostname }).from(assets)
      .where(and(eq(assets.orgId, c.orgId), inArray(assets.id, c.assetIds))).orderBy(asc(assets.name)) : Promise.resolve([]),
    db.select().from(auditLog).where(and(eq(auditLog.entityType, "changes"), eq(auditLog.entityId, c.id))).orderBy(asc(auditLog.createdAt)),
  ]);
  const nameOf = (id: string | null) => people.find((p) => p.id === id)?.name ?? "";
  const options = transitions(c.status, c.category).filter((t) => has(perms, t.need)).map((t) => ({
    ...t, blocked: t.approval && c.createdBy === user.id && user.role !== "admin" ? "You raised this change, so someone else has to approve or reject it." : undefined,
  }));
  const status = CHANGE_STATUSES[c.status as ChangeStatus];
  const timelineText = (h: (typeof history)[number]) => {
    const detail = (h.detail ?? "").replace(/^CHG-\d+: /, "");
    if (h.action === "change.status") {
      const [move, ...rest] = detail.split(". ");
      const [from, to] = move.split(" -> ");
      return <>{STATUS_WORDS[from] ?? from} to <strong>{STATUS_WORDS[to] ?? to}</strong>{rest.length ? <div className="muted">&ldquo;{rest.join(". ")}&rdquo;</div> : null}</>;
    }
    return h.action === "change.created" ? "Raised the change" : h.action === "change.updated" ? `Edited${detail.includes("sent back") ? " (plan changed after approval, sent back for approval)" : ""}` : h.action;
  };
  return (
    <div className="stack" style={{ maxWidth: 1100 }}>
      <PageHead crumbs={[["Change register", "/registers"]]}
        title={<><span className="mono" style={{ fontWeight: 500 }}>{changeRef(c.ref)}</span> {c.title} <span className={`badge ${status?.tone ?? ""}`} style={{ verticalAlign: "middle" }}>{status?.label ?? c.status}</span></>}>
        {has(perms, "edit") ? <Link href={`/registers/${c.id}/edit`} className="btn"><Pencil size={14} />Edit</Link> : null}
        {has(perms, "delete") ? <ConfirmButton action={deleteChangeAction.bind(null, c.id)} question={`Delete ${changeRef(c.ref)}? Its record is removed from the register.`}><Trash2 size={14} />Delete</ConfirmButton> : null}
      </PageHead>
      <ChangeActions changeId={c.id} options={options} />
      <div className="grid-2">
        <div className="stack">
          <section className="card card-body">
            <dl className="fields">
              <div><dt>Organization</dt><dd><Link href={`/orgs/${org.id}`}>{org.name}</Link></dd></div>
              <div><dt>Category</dt><dd>{label(CHANGE_CATEGORIES, c.category)}</dd></div>
              <div><dt>Risk</dt><dd><span className={`badge ${c.risk === "high" ? "badge-expired" : c.risk === "medium" ? "badge-warning" : "badge-ok"}`}>{label(CHANGE_RISKS, c.risk)}</span></dd></div>
              <div><dt>Change owner</dt><dd>{nameOf(c.ownerId) || "None"}</dd></div>
              <div><dt>Requested by</dt><dd>{c.requestedBy ?? ""}</dd></div>
              <div><dt>Raised by</dt><dd>{nameOf(c.createdBy)} {fmtDateTime(c.createdAt)}</dd></div>
              <div><dt>Scheduled</dt><dd>{c.scheduledStart ? `${fmtDateTime(c.scheduledStart)}${c.scheduledEnd ? ` to ${fmtDateTime(c.scheduledEnd)}` : ""}` : "Not scheduled"}</dd></div>
              <div><dt>{c.status === "rejected" ? "Rejected by" : "Approved by"}</dt><dd>{c.approverId ? `${nameOf(c.approverId)}${c.approvedAt ? `, ${fmtDateTime(c.approvedAt)}` : ""}` : c.category === "standard" && c.approvedAt ? "Pre-approved standard change" : "Not yet"}</dd></div>
            </dl>
          </section>
          {([["Description and reason", c.description], ["Implementation plan", c.plan], ["Rollback plan", c.rollback], ["Outcome and notes", c.outcome]] as const).map(([title, text]) => (
            <section key={title} className="card card-body">
              <h2 style={{ marginBottom: 8 }}>{title}</h2>
              {text ? <Markdown source={text} /> : <p className="muted">Not written yet.</p>}
            </section>
          ))}
        </div>
        <div className="stack">
          <section className="card">
            <div className="card-head"><h2>Affected systems</h2></div>
            {systems.length ? <table><tbody>{systems.map((s) => (
              <tr key={s.id}><td className="primary"><Link href={`/orgs/${org.id}/assets/${s.id}`} className="with-icon"><EntryIcon icon={s.type} />{s.name}</Link></td><td className="mono muted small">{s.hostname ?? ""}</td></tr>
            ))}</tbody></table> : <div className="card-body muted">None listed.</div>}
          </section>
          <section className="card">
            <div className="card-head"><h2>Timeline</h2></div>
            <ul className="timeline">{history.map((h) => (
              <li key={h.id}><span className="muted small">{fmtDateTime(h.createdAt)} · {h.actor}</span><div>{timelineText(h)}</div></li>
            ))}</ul>
          </section>
        </div>
      </div>
    </div>
  );
}
