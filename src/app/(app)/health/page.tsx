import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { accessibleOrgs, audit, permsForOrgs } from "@/lib/access";
import { isOld, passwordHealth, type HealthRow } from "@/lib/health";
import { ITEM_TYPES } from "@/lib/entities";
import { Empty, PageHead } from "@/components/server";
import { ActionForm, Submit } from "@/components/ui";
import { breachSettings, healthSettings } from "@/lib/settings";
import { checkMyBreachesAction } from "@/app/integration-actions";

export const metadata = { title: "Password health" };

const FILTERS = [["all", "All issues"], ["breached", "Breached"], ["weak", "Weak"], ["reused", "Reused"], ["old", "Old"], ["expired", "Expired"]] as const;
const issues = (r: HealthRow) => [r.breaches ? "breached" : "", r.weak ? "weak" : "", r.reusedWith.length ? "reused" : "", isOld(r) ? "old" : "", r.expired ? "expired" : ""].filter(Boolean);

export default async function HealthPage({ searchParams }: { searchParams: Promise<{ show?: string; org?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const orgs = await accessibleOrgs(user);
  const perms = await permsForOrgs(user, orgs);
  // Only vaults where this person may use secrets: the report reads every password in them.
  const usable = orgs.filter((o) => perms[o.id]?.includes("reveal"));
  const scope = usable.filter((o) => !sp.org || o.id === sp.org);
  const [rows, breach, rules] = await Promise.all([passwordHealth(scope.map((o) => o.id)), breachSettings(), healthSettings()]);
  await audit(user, "health.viewed", { entityType: "health", entityId: user.id, detail: `${rows.length} passwords in ${scope.length} vault(s)`, dedupeMinutes: 10 });
  const show = FILTERS.some(([k]) => k === sp.show) ? sp.show! : "all";
  const flagged = rows.filter((r) => issues(r).length);
  const listed = flagged.filter((r) => show === "all" || issues(r).includes(show)).sort((a, b) => issues(b).length - issues(a).length || a.name.localeCompare(b.name));
  const count = (k: string) => flagged.filter((r) => issues(r).includes(k)).length;
  const healthy = rows.length - flagged.length;
  const score = rows.length ? Math.round((healthy / rows.length) * 100) : 100;
  const groups = new Map<string, HealthRow[]>();
  for (const r of rows.filter((x) => x.reusedWith.length)) {
    const key = [`${r.name} (${r.orgName})`, ...r.reusedWith].sort().join("|");
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const fieldLabel = (r: HealthRow) => r.kind === "items" ? Object.values(ITEM_TYPES).flatMap((t) => t.fields).find((f) => f.name === r.field)?.label ?? r.field : "Password";
  const href = (q: Record<string, string>) => `/health?${new URLSearchParams({ ...(sp.org ? { org: sp.org } : {}), ...q })}`;

  return (
    <div className="stack">
      <PageHead eyebrow="Vault" back={["Dashboard", "/"]} title="Password health" sub="Weak, reused, old and breached passwords in every vault you can use secrets in.">
        <form className="row">
          <select name="org" defaultValue={sp.org ?? ""} aria-label="Vault" style={{ width: 230 }}>
            <option value="">All vaults I can use secrets in</option>
            {usable.map((o) => <option key={o.id} value={o.id}>{o.ownerId ? "My vault (private)" : o.name}</option>)}
          </select>
          <button className="btn" type="submit">Show</button>
        </form>
      </PageHead>
      <p className="muted">Checks every stored password in vaults where you can use secrets. Passwords are compared in memory on the server and never shown here. {rules.oldAfterDays !== null ? `Old means not changed for more than ${rules.oldAfterDays} days. ` : ""}Weak includes anything under {rules.minLength} characters.{user.role === "admin" ? <> Change these under <Link href="/admin/password-health">Settings, Password health</Link>.</> : null}</p>
      <div className="row muted small">
        {breach.enabled ? (
          <>
            <span>Breach check: {rows.filter((r) => r.breaches !== null).length} of {rows.length} passwords checked against Have I Been Pwned.</span>
            <ActionForm action={checkMyBreachesAction.bind(null, sp.org ?? "")} className="row"><Submit className="btn btn-sm">Check now</Submit></ActionForm>
          </>
        ) : <span>Breached password checking is off.{user.role === "admin" ? <> Turn it on under <Link href="/admin/password-health#breaches">Settings, Password health</Link>.</> : " An administrator can turn it on."}</span>}
      </div>
      <div className="grid-stats">
        <div className={`card stat health-score ${score >= 90 ? "good" : score >= 70 ? "fair" : "poor"}`}><div className="value">{score}%</div><div className="label">{healthy} of {rows.length} healthy</div></div>
        {FILTERS.slice(1).map(([k, l]) => (
          <Link key={k} href={href({ show: k })} className="card stat"><div className="value">{count(k)}</div><div className="label">{l}</div></Link>
        ))}
      </div>
      <section className="card">
        <div className="card-head">
          <div className="row">{FILTERS.map(([k, l]) => <Link key={k} href={href({ show: k })} className={`btn btn-sm ${show === k ? "btn-primary" : ""}`}>{l}</Link>)}</div>
        </div>
        {listed.length ? (
          <div className="table-wrap"><table>
            <thead><tr><th>Entry</th><th>Vault</th><th>Issues</th><th>Last changed</th></tr></thead>
            <tbody>{listed.map((r) => (
              <tr key={`${r.id}-${r.field}`}>
                <td className="primary"><Link href={`/orgs/${r.orgId}/${r.kind}/${r.id}`}>{r.name}</Link>{r.kind === "items" ? <div className="muted small">{fieldLabel(r)}</div> : null}</td>
                <td>{r.orgName}</td>
                <td><div className="row" style={{ gap: 4 }}>
                  {r.breaches ? <span className="badge badge-expired" title="Seen in data breaches according to Have I Been Pwned. Change it.">Breached: seen {r.breaches.toLocaleString("en-AU")} time{r.breaches === 1 ? "" : "s"}</span> : null}
                  {r.weak ? <span className="badge badge-expired" title={`About ${r.bits} bits`}>Weak: {r.weak.toLowerCase()}</span> : null}
                  {r.reusedWith.length ? <span className="badge badge-warning" title={r.reusedWith.join("\n")}>Reused in {r.reusedWith.length} other place{r.reusedWith.length === 1 ? "" : "s"}</span> : null}
                  {isOld(r) ? <span className="badge">Old</span> : null}
                  {r.expired ? <span className="badge badge-expired">Expired</span> : null}
                </div></td>
                <td className="nowrap muted small">{r.ageDays === 0 ? "Today" : `${r.ageDays} day${r.ageDays === 1 ? "" : "s"} ago`}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <Empty title={rows.length ? "No issues in this view" : "No passwords to check"} />}
      </section>
      {groups.size ? (
        <section className="card">
          <div className="card-head"><h2>Reused passwords</h2><span className="muted small">Each group shares one password</span></div>
          <ul className="reuse-groups">
            {[...groups.values()].map((g, i) => <li key={i}>{g.map((r) => <Link key={`${r.id}-${r.field}`} href={`/orgs/${r.orgId}/${r.kind}/${r.id}`} className="badge">{r.name} · {r.orgName}</Link>)}</li>)}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
