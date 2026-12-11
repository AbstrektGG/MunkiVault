import { notFound } from "next/navigation";
import { BackLink } from "@/components/BackLink";
import { requireOrg } from "@/lib/access";
import { ASSET_TYPES, PROTOCOLS, defFor, isItemType, isKind, lowerLabel, canLinkCredentials } from "@/lib/entities";
import { listEntries } from "@/lib/store";
import { folderOptions, listFolders } from "@/lib/folders";
import { EntryForm } from "@/components/EntryForm";

export default async function NewEntry({ params, searchParams }: { params: Promise<{ orgId: string; kind: string }>; searchParams: Promise<{ asset?: string; folder?: string; linkTo?: string; name?: string; type?: string; protocol?: string }> }) {
  const { orgId, kind } = await params;
  if (!isKind(kind)) notFound();
  await requireOrg(orgId, "edit");
  const { asset: preset, folder, linkTo, name, type, protocol } = await searchParams;
  if (kind === "items" && !isItemType(type)) notFound();
  const def = defFor(kind, type);
  // Presets from the Add entry picker, for example an RDP or SSH session.
  const presets: Record<string, string | null> = {};
  if (kind === "assets") {
    if (PROTOCOLS.some(([v]) => v === protocol)) presets.protocol = protocol!;
    if (ASSET_TYPES.some(([v]) => v === type)) presets.type = type!;
  }
  const assetRows = await listEntries("assets", orgId);
  const assets = kind === "assets" ? [] : assetRows.map((a) => ({ id: a.id, name: a.name }));
  // "New credential" from a system or a Web login: link it there once it is saved.
  const linkDevice = kind === "credentials" && linkTo
    ? assetRows.find((a) => a.id === linkTo) ?? (await listEntries("items", orgId)).find((i) => i.id === linkTo && canLinkCredentials("items", i.type as string | null))
    : undefined;
  const credentialOptions = canLinkCredentials(kind, type) ? (await listEntries("credentials", orgId)).map((c) => ({ id: c.id, label: c.username ? `${c.name} (${c.username})` : c.name })) : [];
  const allFolders = await listFolders(orgId);
  const folderId = allFolders.some((f) => f.id === folder) ? folder! : null;
  return (
    <div className="stack">
      <div>
        {folderId
          ? <BackLink href={`/orgs/${orgId}/folders/${folderId}`} label={allFolders.find((f) => f.id === folderId)!.name} />
          : <BackLink href={`/orgs/${orgId}`} label="top level" />}
        <h2>New {lowerLabel(def.singular)}</h2>
      </div>
      {linkDevice ? <p className="muted">It will be linked to {linkDevice.name} when you save.</p> : null}
      <EntryForm kind={kind} orgId={orgId} id={null} version={0} stored={[]} assets={assets}
        values={{ ...presets, assetId: assets.some((a) => a.id === preset) ? preset! : null, name: name ? String(name).slice(0, 200) : null }}
        type={kind === "items" ? type : undefined}
        folders={folderOptions(allFolders)} folderId={folderId ?? ((linkDevice?.folderId as string | null) ?? null)}
        credentialOptions={credentialOptions} linkTo={linkDevice?.id ?? null}
        cancelHref={folderId ? `/orgs/${orgId}/folders/${folderId}` : `/orgs/${orgId}`} />
    </div>
  );
}
