import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, desc, eq, ilike, inArray } from "drizzle-orm";
import { Plus } from "lucide-react";
import { db } from "@/db";
import { documents, organizations } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { accessibleOrgs, has, permsForOrgs } from "@/lib/access";
import { fmtDateTime } from "@/lib/format";
import { Empty, PageHead } from "@/components/server";
import { EntryIcon } from "@/components/icons";

export const metadata = { title: "Runbooks" };

const orgLabel = (name: string, ownerId: string | null) => (ownerId ? "My vault" : name);

// Every Markdown document across the organizations you can open: runbooks, procedures, notes.
// Documents stay in their organization's vault; this is one place to find and start them.
export default async function RunbooksPage({ searchParams }: { searchParams: Promise<{ q?: string; org?: string; sort?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const orgs = await accessibleOrgs(user);
  const perms = await permsForOrgs(user, orgs);
  const visible = orgs.filter((o) => perms[o.id]);
  const writable = visible.filter((o) => has(perms[o.id], "edit"));
  const scope = visible.filter((o) => !sp.org || o.id === sp.org).map((o) => o.id);
  const q = (sp.q ?? "").trim();
  const byName = sp.sort === "name";
  const rows = scope.length ? await db.select({
    id: documents.id, orgId: documents.orgId, name: documents.name, updatedAt: documents.updatedAt,
    orgName: organizations.name, ownerId: organizations.ownerId,
  }).from(documents).innerJoin(organizations, eq(organizations.id, documents.orgId))
    .where(and(inArray(documents.orgId, scope), q ? ilike(documents.name, `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`) : undefined))
    .orderBy(byName ? asc(documents.name) : desc(documents.updatedAt)).limit(500) : [];

  async function newRunbook(form: FormData) {
    "use server";
    const orgId = String(form.get("orgId") ?? "");
    redirect(`/orgs/${encodeURIComponent(orgId)}/documents/new`);
  }

  const params = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(q ? { q } : {}), ...(sp.org ? { org: sp.org } : {}), ...(byName ? { sort: "name" } : {}), ...extra });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    return `/runbooks?${p}`;
  };

  return (
    <div className="stack">
      <PageHead eyebrow="Documentation" title="Runbooks" sub="Every Markdown document across your organizations: runbooks, procedures and notes. Each lives in its organization's vault." >
        {writable.length ? (
          <form action={newRunbook} className="input-row" style={{ gap: 8 }}>
            {writable.length > 1 ? (
              <select name="orgId" aria-label="Organization for the new runbook" defaultValue={sp.org && writable.some((o) => o.id === sp.org) ? sp.org : writable.find((o) => !o.ownerId)?.id ?? writable[0].id}>
                {writable.map((o) => <option key={o.id} value={o.id}>{orgLabel(o.name, o.ownerId)}</option>)}
              </select>
            ) : <input type="hidden" name="orgId" value={writable[0].id} />}
            <button type="submit" className="btn btn-primary"><Plus size={15} />New runbook</button>
          </form>
        ) : null}
      </PageHead>
      <form className="input-row" action="/runbooks" style={{ gap: 8, maxWidth: 720 }}>
        <input type="search" name="q" defaultValue={q} placeholder="Filter by title" aria-label="Filter by title" style={{ flex: "2 1 260px" }} />
        {visible.length > 1 ? (
          <select name="org" defaultValue={sp.org ?? ""} aria-label="Organization" style={{ flex: "1 1 200px" }}>
            <option value="">All organizations</option>
            {visible.map((o) => <option key={o.id} value={o.id}>{orgLabel(o.name, o.ownerId)}</option>)}
          </select>
        ) : null}
        {byName ? <input type="hidden" name="sort" value="name" /> : null}
        <button type="submit" className="btn">Filter</button>
      </form>
      <section className="card">
        {rows.length ? (
          <div className="table-wrap"><table>
            <thead><tr>
              <th><Link href={params({ sort: "name" })}>Title</Link></th>
              <th>Organization</th>
              <th><Link href={params({ sort: "" })}>Updated</Link></th>
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td className="primary"><Link href={`/orgs/${r.orgId}/documents/${r.id}`} className="with-icon"><EntryIcon icon="document" />{r.name}</Link></td>
                <td><Link href={`/orgs/${r.orgId}`}>{orgLabel(r.orgName, r.ownerId)}</Link></td>
                <td className="nowrap muted small">{fmtDateTime(r.updatedAt)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <Empty title={q || sp.org ? "No documents match" : "No runbooks yet"}>
          {q || sp.org ? <p><Link href="/runbooks">Clear the filter</Link></p> : <p>Write a runbook in Markdown: steps, commands, links to systems with [[double brackets]].</p>}
        </Empty>}
      </section>
    </div>
  );
}
