import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { assets } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { activeUsers, sharedOrgsWithPerms } from "@/lib/procedures-server";
import { ChangeForm } from "@/components/procedures/ChangeForm";
import { PageHead } from "@/components/server";

export const metadata = { title: "New change" };

export default async function NewChange({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const orgs = (await sharedOrgsWithPerms(user)).filter((o) => o.perms.includes("edit"));
  const org = orgs.find((o) => o.id === sp.org);
  if (!org) {
    return (
      <div className="stack" style={{ maxWidth: 640 }}>
        <PageHead title="New change" crumbs={[["Change register", "/registers"]]} />
        {orgs.length ? (
          <form className="card card-body">
            <label htmlFor="org">Which organization is this change for?</label>
            <div className="row"><select id="org" name="org" required defaultValue="" style={{ flex: 1 }}>
              <option value="" disabled>Choose...</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select><button type="submit" className="btn btn-primary">Continue</button></div>
          </form>
        ) : <p className="alert alert-error">You need Create and edit permission on an organization to raise a change.</p>}
      </div>
    );
  }
  const [systems, people] = await Promise.all([
    db.select({ id: assets.id, name: assets.name }).from(assets).where(eq(assets.orgId, org.id)).orderBy(asc(assets.name)),
    activeUsers(),
  ]);
  return (
    <div className="stack" style={{ maxWidth: 980 }}>
      <PageHead title={`New change for ${org.name}`} crumbs={[["Change register", "/registers"]]} />
      <ChangeForm orgId={org.id} systems={systems} people={people} me={user.id} cancelHref="/registers" />
    </div>
  );
}
