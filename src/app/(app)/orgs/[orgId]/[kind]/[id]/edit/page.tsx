import { notFound } from "next/navigation";
import { BackLink } from "@/components/BackLink";
import { requireOrg } from "@/lib/access";
import { defFor, isKind, canLinkCredentials } from "@/lib/entities";
import { getEntry, listEntries } from "@/lib/store";
import { folderOptions, listFolders } from "@/lib/folders";
import { itemLinkedCredentials, linkedCredentials } from "@/lib/credentials";
import { EntryForm } from "@/components/EntryForm";

export default async function EditEntry({ params }: { params: Promise<{ orgId: string; kind: string; id: string }> }) {
  const { orgId, kind, id } = await params;
  if (!isKind(kind)) notFound();
  await requireOrg(orgId, "edit");
  const entry = await getEntry(kind, orgId, id);
  if (!entry) notFound();
  const def = defFor(kind, entry.type);
  const assets = kind === "assets" ? [] : (await listEntries("assets", orgId)).map((a) => ({ id: a.id, name: a.name }));
  // Ciphertext stays on the server; the form only learns which secrets exist.
  const values: Record<string, string | number | null> = {};
  const stored: string[] = [];
  for (const f of def.fields) {
    if (f.kind === "secret") { if (entry[f.name]) stored.push(f.name); }
    else values[f.name] = (entry[f.name] as string | number | null) ?? null;
  }
  const linkable = canLinkCredentials(kind, entry.type as string | null);
  const credentialOptions = linkable ? (await listEntries("credentials", orgId)).map((c) => ({ id: c.id, label: c.username ? `${c.name} (${c.username})` : c.name })) : [];
  const linkedIds = kind === "assets" ? (await linkedCredentials(id)).map((c) => c.id) : linkable ? (await itemLinkedCredentials(id)).map((c) => c.id) : [];
  return (
    <div className="stack">
      <div><BackLink href={`/orgs/${orgId}/${kind}/${id}`} label={entry.name} /><h2>Edit {entry.name}</h2></div>
      <EntryForm kind={kind} orgId={orgId} id={id} version={entry.version} values={values} stored={stored} assets={assets}
        folders={folderOptions(await listFolders(orgId))} folderId={(entry.folderId as string | null) ?? null} type={kind === "items" ? String(entry.type) : undefined}
        credentialOptions={credentialOptions} linkedIds={linkedIds} cancelHref={`/orgs/${orgId}/${kind}/${id}`} />
    </div>
  );
}
