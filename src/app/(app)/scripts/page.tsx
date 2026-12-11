import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { Plus } from "lucide-react";
import { db } from "@/db";
import { items, organizations } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { accessibleOrgs, has, permsForOrgs } from "@/lib/access";
import { fmtDate } from "@/lib/format";
import { languageLabel, scriptFileName, SCRIPT_LANGUAGES } from "@/lib/scripts";
import { Empty, PageHead } from "@/components/server";
import { CopyButton } from "@/components/ui";
import { DownloadButton } from "@/components/DownloadButton";

export const metadata = { title: "Scripts" };

const orgLabel = (name: string, ownerId: string | null) => (ownerId ? "My vault" : name);
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

// The script repository: every Script entry across the organizations you can open, searchable by title,
// notes and the script itself. Each script stays in its organization's vault, with its history and access.
export default async function ScriptsPage({ searchParams }: { searchParams: Promise<{ q?: string; org?: string; lang?: string; sort?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const orgs = await accessibleOrgs(user);
  const perms = await permsForOrgs(user, orgs);
  const visible = orgs.filter((o) => perms[o.id]);
  const writable = visible.filter((o) => has(perms[o.id], "edit"));
  const scope = visible.filter((o) => !sp.org || o.id === sp.org).map((o) => o.id);
  const q = (sp.q ?? "").trim();
  const lang = SCRIPT_LANGUAGES.some(([v]) => v === sp.lang) ? sp.lang! : "";
  const byName = sp.sort === "name";
  const rows = scope.length ? await db.select({
    id: items.id, orgId: items.orgId, name: items.name, data: items.data, updatedAt: items.updatedAt,
    orgName: organizations.name, ownerId: organizations.ownerId,
  }).from(items).innerJoin(organizations, eq(organizations.id, items.orgId))
    .where(and(
      inArray(items.orgId, scope), eq(items.type, "script"),
      q ? or(ilike(items.name, like(q)), ilike(sql`${items.data}->>'script'`, like(q)), ilike(sql`${items.data}->>'notes'`, like(q))) : undefined,
      lang ? (lang === "other" ? sql`coalesce(${items.data}->>'language', 'other') not in ('powershell','bash','cmd','python','sql')` : sql`${items.data}->>'language' = ${lang}`) : undefined,
    ))
    .orderBy(byName ? asc(items.name) : desc(items.updatedAt)).limit(500) : [];

  async function newScript(form: FormData) {
    "use server";
    redirect(`/orgs/${encodeURIComponent(String(form.get("orgId") ?? ""))}/items/new?type=script`);
  }

  const params = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(q ? { q } : {}), ...(sp.org ? { org: sp.org } : {}), ...(lang ? { lang } : {}), ...(byName ? { sort: "name" } : {}), ...extra });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    return `/scripts?${p}`;
  };
  const filtered = Boolean(q || sp.org || lang);

  return (
    <div className="stack">
      <PageHead eyebrow="Tools" title="Scripts" sub="Your script repository: PowerShell, shell, batch, Python and SQL across every organization. Each script lives in its organization's vault, with its history.">
        {writable.length ? (
          <form action={newScript} className="input-row" style={{ gap: 8 }}>
            {writable.length > 1 ? (
              <select name="orgId" aria-label="Organization for the new script" defaultValue={sp.org && writable.some((o) => o.id === sp.org) ? sp.org : writable.find((o) => o.kind === "internal")?.id ?? writable.find((o) => !o.ownerId)?.id ?? writable[0].id}>
                {writable.map((o) => <option key={o.id} value={o.id}>{orgLabel(o.name, o.ownerId)}</option>)}
              </select>
            ) : <input type="hidden" name="orgId" value={writable[0].id} />}
            <button type="submit" className="btn btn-primary"><Plus size={15} />New script</button>
          </form>
        ) : null}
      </PageHead>
      <form className="input-row" action="/scripts" style={{ gap: 8, maxWidth: 900 }}>
        <input type="search" name="q" defaultValue={q} placeholder="Search titles, notes and script text" aria-label="Search scripts" style={{ flex: "3 1 260px" }} />
        <select name="lang" defaultValue={lang} aria-label="Language" style={{ flex: "1 1 150px" }}>
          <option value="">All languages</option>
          {SCRIPT_LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {visible.length > 1 ? (
          <select name="org" defaultValue={sp.org ?? ""} aria-label="Organization" style={{ flex: "1 1 180px" }}>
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
              <th>Language</th>
              <th>Organization</th>
              <th><Link href={params({ sort: "" })}>Updated</Link></th>
              <th />
            </tr></thead>
            <tbody>{rows.map((r) => {
              const text = typeof r.data.script === "string" ? r.data.script : "";
              const language = typeof r.data.language === "string" ? r.data.language : null;
              const first = text.split("\n").find((l) => l.trim())?.trim() ?? "";
              return (
                <tr key={r.id}>
                  <td className="primary">
                    <Link href={`/orgs/${r.orgId}/items/${r.id}`}>{r.name}</Link>
                    {first ? <div className="muted small mono" style={{ maxWidth: 340, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{first}</div> : null}
                  </td>
                  <td><span className="badge">{languageLabel(language)}</span></td>
                  <td><Link href={`/orgs/${r.orgId}`}>{orgLabel(r.orgName, r.ownerId)}</Link></td>
                  <td className="nowrap muted small">{fmtDate(r.updatedAt)}</td>
                  <td className="nowrap">{text ? <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}><CopyButton value={text} label="" title="Copy the script" /><DownloadButton text={text} fileName={scriptFileName(r.name, language)} label="" /></span> : null}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        ) : <Empty title={filtered ? "No scripts match" : "No scripts yet"}>
          {filtered ? <p><Link href="/scripts">Clear the filter</Link></p> : <p>Keep the scripts and one-liners your team reuses here, so they are found, copied and kept up to date in one place.</p>}
        </Empty>}
      </section>
    </div>
  );
}
