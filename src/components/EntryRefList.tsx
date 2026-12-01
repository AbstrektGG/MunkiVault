import Link from "next/link";
import { EntryIcon } from "./icons";

type Ref = { kind: string; entityId: string; orgId: string; orgName: string; name: string; icon: string };

// A full-page list of entries (favourites, recently used) with their organization.
export function EntryRefList({ rows }: { rows: Ref[] }) {
  return (
    <div className="table-wrap"><table>
      <thead><tr><th>Entry</th><th>Organization</th></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={`${r.kind}-${r.entityId}`}>
          <td className="primary"><Link href={`/orgs/${r.orgId}/${r.kind}/${r.entityId}`} className="with-icon"><EntryIcon icon={r.icon} />{r.name}</Link></td>
          <td className="muted">{r.orgName.startsWith("Personal vault") ? "My vault" : <Link href={`/orgs/${r.orgId}`}>{r.orgName}</Link>}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}
