import { requireUser } from "@/lib/auth";
import { accessibleOrgs } from "@/lib/access";
import { recentFor } from "@/lib/extras";
import { EntryRefList } from "@/components/EntryRefList";
import { Empty, PageHead } from "@/components/server";

export const metadata = { title: "Recently used" };

export default async function Page() {
  const user = await requireUser();
  const orgs = await accessibleOrgs(user);
  const rows = await recentFor(user.id, orgs.map((o) => o.id), 50);
  return (
    <div className="stack">
      <PageHead eyebrow="Overview" back={["Dashboard", "/"]} title="Recently used" />
      <p className="muted">The last 50 entries you opened.</p>
      <section className="card">{rows.length ? <EntryRefList rows={rows} /> : <Empty title="Entries you open appear here" />}</section>
    </div>
  );
}
