import Link from "next/link";
import type { Folder } from "@/lib/folders";
import { BackLink } from "./BackLink";

// "Organization root / Site / Folder" trail, each part a link.
// With a "Back to ..." link above it, to the last part of the trail: the folder an entry or folder is in.
export function FolderCrumbs({ orgId, path, tail }: { orgId: string; path: Folder[]; tail?: { label: string; href: string } }) {
  const last = path.at(-1);
  const up = tail ?? (last ? { label: last.name, href: `/orgs/${orgId}/folders/${last.id}` } : { label: "top level", href: `/orgs/${orgId}` });
  return (
    <>
    <BackLink href={up.href} label={up.label} />
    <div className="crumbs">
      <Link href={`/orgs/${orgId}`}>Top level</Link>
      {path.map((f) => <span key={f.id}> / <Link href={`/orgs/${orgId}/folders/${f.id}`}>{f.name}</Link></span>)}
      {tail ? <span> / <Link href={tail.href}>{tail.label}</Link></span> : null}
    </div>
    </>
  );
}
