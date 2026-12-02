import Link from "next/link";
import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { organizations, trash, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { accessibleOrgs, has, permsForOrgs } from "@/lib/access";
import { ENTITIES, isKind } from "@/lib/entities";
import { retentionSettings } from "@/lib/settings";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { Empty, PageHead } from "@/components/server";
import { EntryIcon } from "@/components/icons";
import { EmptyTrashButton, TrashItemButtons } from "@/components/TrashButtons";

export const metadata = { title: "Recycle bin" };

const ICONS: Record<string, string> = { credentials: "credential", certificates: "certificate", otp: "otp", documents: "document" };
const iconOf = (kind: string, type: string | null) => kind === "assets" ? type ?? "server" : kind === "items" ? `item:${type}` : ICONS[kind] ?? "document";

export default async function TrashPage() {
  const user = await requireUser();
  const orgs = await accessibleOrgs(user);
  const perms = await permsForOrgs(user, orgs);
  const orgIds = orgs.filter((o) => perms[o.id]).map((o) => o.id);
  const s = await retentionSettings();
  const rows = orgIds.length ? await db.select({ t: trash, orgName: organizations.name, ownerId: organizations.ownerId, by: users.name })
    .from(trash).innerJoin(organizations, eq(organizations.id, trash.orgId)).leftJoin(users, eq(users.id, trash.deletedBy))
    .where(inArray(trash.orgId, orgIds)).orderBy(desc(trash.deletedAt)).limit(1000) : [];
  const purgeable = rows.filter((r) => has(perms[r.t.orgId], "delete")).length;
  const keep = [s.binDays !== null ? `kept for ${s.binDays} day${s.binDays === 1 ? "" : "s"}` : "kept until emptied",
    s.binMaxItems !== null ? `up to ${s.binMaxItems.toLocaleString("en")} per organization` : ""].filter(Boolean).join(", ");
  return (
    <div className="stack">
      <PageHead eyebrow="Vault" title="Recycle bin" sub={`Deleted entries, with their history, tags and attachments, ${keep}. Restore puts them back where they were.`}>
        {purgeable ? <EmptyTrashButton count={purgeable} /> : null}
      </PageHead>
      <section className="card">
        {rows.length ? (
          <div className="table-wrap"><table>
            <thead><tr><th>Name</th><th>Type</th><th>Organization</th><th>Deleted</th><th>Removed for good</th><th /></tr></thead>
            <tbody>{rows.map(({ t, orgName, ownerId, by }) => {
              const label = isKind(t.kind) ? ENTITIES[t.kind].singular : t.kind;
              const gone = s.binDays !== null ? new Date(t.deletedAt.getTime() + s.binDays * 86_400_000) : null;
              return (
                <tr key={t.id}>
                  <td className="primary"><span className="with-icon"><EntryIcon icon={iconOf(t.kind, t.type)} />{t.name}</span></td>
                  <td className="muted">{label}</td>
                  <td>{ownerId ? "My vault" : <Link href={`/orgs/${t.orgId}`}>{orgName}</Link>}</td>
                  <td className="nowrap" title={fmtDateTime(t.deletedAt)}>{fmtDate(t.deletedAt.toISOString().slice(0, 10))}<div className="muted small">{by ?? "a removed user"}</div></td>
                  <td className="nowrap muted">{gone ? fmtDate(gone.toISOString().slice(0, 10)) : "When emptied"}</td>
                  <td><TrashItemButtons id={t.id} name={t.name} canRestore={has(perms[t.orgId], "edit")} canPurge={has(perms[t.orgId], "delete")} /></td>
                </tr>
              );
            })}</tbody>
          </table></div>
        ) : <Empty title="The recycle bin is empty"><p>Deleted entries wait here before they are removed for good.</p></Empty>}
      </section>
    </div>
  );
}
