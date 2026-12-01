import Link from "next/link";
import { ENTITIES, ITEM_TYPES, KINDS, type Kind } from "@/lib/entities";
import { AddEntryButton } from "./AddEntryButton";
import { childFolders, entriesIn } from "@/lib/folders";
import { fmtDate } from "@/lib/format";
import { EntryIcon, FolderIcon, entryIconKey } from "./icons";
import { iconChoices } from "@/lib/entry-icons";
import { iconSpec } from "@/lib/icon-library";
import { Empty, ExpiryBadge } from "./server";

function detail(kind: Kind, row: Record<string, unknown>) {
  if (kind === "assets") return <span className="mono">{String(row.hostname || row.ipAddress || "")}</span>;
  if (kind === "credentials") return <span className="mono">{String(row.username ?? "")}</span>;
  if (kind === "certificates") return <span className="mono">{String(row.host ?? "")}</span>;
  if (kind === "items") {
    const t = ITEM_TYPES[String(row.type)];
    const key = t?.columns.find((c) => c !== "expiresAt" && row[c]);
    return key ? <span className={t.fields.find((f) => f.name === key)?.mono ? "mono" : undefined}>{String(row[key])}</span> : null;
  }
  if (kind === "otp") return <span>{[row.issuer, row.account].filter(Boolean).join(" · ")}</span>;
  return null;
}

function expiry(kind: Kind, row: Record<string, unknown>) {
  const date = (kind === "certificates" ? row.notAfter : kind === "credentials" || kind === "items" ? row.expiresAt : kind === "assets" ? row.warrantyExpires : null) as string | null;
  return date ? <span className="row nowrap">{fmtDate(date)} <ExpiryBadge date={date} /></span> : null;
}

export async function FolderContents({ orgId, folderId, canEdit }: { orgId: string; folderId: string | null; canEdit: boolean }) {
  const [subfolders, entries] = await Promise.all([childFolders(orgId, folderId), entriesIn(orgId, folderId)]);
  const choices = await iconChoices(KINDS.flatMap((k) => entries[k].map((r) => ({ kind: k, id: (r as { id: string }).id }))));
  const rows = KINDS.flatMap((k) => entries[k].map((row) => ({ kind: k, row: row as unknown as Record<string, unknown> & { id: string; name: string; updatedAt: Date } })))
    .sort((a, b) => a.row.name.localeCompare(b.row.name, undefined, { sensitivity: "base" }));
  return (
    <section className="card">
      <div className="card-head">
        <h2>{folderId ? "Contents" : "Folders and entries"}</h2>
        {canEdit ? <AddEntryButton orgId={orgId} folderId={folderId} /> : null}
      </div>
      {subfolders.length || rows.length ? (
        <div className="table-wrap"><table>
          <thead><tr><th>Name</th><th>Type</th><th>Detail</th><th>Expires</th><th>Updated</th></tr></thead>
          <tbody>
            {subfolders.map((f) => (
              <tr key={f.id}>
                <td className="primary"><Link href={`/orgs/${orgId}/folders/${f.id}`} className="with-icon"><FolderIcon icon={f.icon} />{f.name}</Link></td>
                <td className="muted">Folder</td><td /><td /><td className="muted small nowrap">{fmtDate(f.updatedAt)}</td>
              </tr>
            ))}
            {rows.map(({ kind, row }) => (
              <tr key={`${kind}-${row.id}`}>
                <td className="primary"><Link href={`/orgs/${orgId}/${kind}/${row.id}`} className="with-icon"><EntryIcon icon={iconSpec(entryIconKey(kind, row), choices.get(`${kind}:${row.id}`))} />{row.name}</Link></td>
                <td className="muted">{kind === "items" ? ITEM_TYPES[String(row.type)]?.label ?? "Entry" : ENTITIES[kind].singular}</td>
                <td>{detail(kind, row)}</td>
                <td>{expiry(kind, row)}</td>
                <td className="muted small nowrap">{fmtDate(row.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : (
        <Empty title={folderId ? "This folder is empty" : "Nothing here yet"}>
          {canEdit ? <p>Use Add entry, or right-click in the tree, to add something here.</p> : null}
        </Empty>
      )}
    </section>
  );
}
