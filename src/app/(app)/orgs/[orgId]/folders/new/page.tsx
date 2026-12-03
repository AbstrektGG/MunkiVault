import { requireOrg } from "@/lib/access";
import { BackLink } from "@/components/BackLink";
import { folderOptions, listFolders } from "@/lib/folders";
import { FolderForm } from "@/components/FolderForm";

export default async function NewFolder({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: Promise<{ parent?: string }> }) {
  const { orgId } = await params;
  await requireOrg(orgId, "edit");
  const all = await listFolders(orgId);
  const parent = (await searchParams).parent;
  const parentId = all.some((f) => f.id === parent) ? parent! : null;
  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <div>
        {parentId ? <BackLink href={`/orgs/${orgId}/folders/${parentId}`} label={all.find((f) => f.id === parentId)!.name} /> : <BackLink href={`/orgs/${orgId}`} label="top level" />}
        <h2>New folder</h2>
      </div>
      <FolderForm orgId={orgId} parentId={parentId} parents={folderOptions(all)}
        cancelHref={parentId ? `/orgs/${orgId}/folders/${parentId}` : `/orgs/${orgId}`} />
    </div>
  );
}
