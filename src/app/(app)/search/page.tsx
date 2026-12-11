import Link from "next/link";
import { and, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { assets, certificates, credentials, documents, entryNotes, entryTags, items, otps } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { accessibleOrgs } from "@/lib/access";
import { ENTITIES, ITEM_TYPES, isKind, type Kind } from "@/lib/entities";
import { labelRefs, normaliseTag } from "@/lib/extras";
import { Empty, PageHead } from "@/components/server";

export const metadata = { title: "Search" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser();
  const q = String((await searchParams).q ?? "").trim().slice(0, 100);
  const orgs = await accessibleOrgs(user);
  const ids = orgs.map((o) => o.id);
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  type Hit = { kind: Kind; id: string; orgId: string; name: string; extra: string | null; noteId?: string };
  let hits: Hit[] = [];
  const tagQuery = q.startsWith("#") ? normaliseTag(q) : "";
  if (tagQuery && ids.length) {
    const rows = await db.select({ kind: entryTags.kind, entityId: entryTags.entityId }).from(entryTags).where(and(inArray(entryTags.orgId, ids), eq(entryTags.tag, tagQuery))).limit(200);
    const labelled = await labelRefs(rows);
    hits = labelled.filter((l) => isKind(l.kind)).map((l) => ({ kind: l.kind as Kind, id: l.entityId, orgId: l.orgId, name: l.name, extra: `#${tagQuery}` }));
  } else if (q.length >= 2 && ids.length) {
    const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const any = (...cols: Parameters<typeof ilike>[0][]) => or(...cols.map((c) => ilike(c, like))) as SQL;
    const [a, c, s, d, o, it, ns] = await Promise.all([
      db.select({ id: assets.id, orgId: assets.orgId, name: assets.name, extra: assets.hostname }).from(assets)
        .where(and(inArray(assets.orgId, ids), any(assets.name, assets.hostname, assets.ipAddress, assets.serialNumber, assets.os, assets.notes))).limit(50),
      db.select({ id: credentials.id, orgId: credentials.orgId, name: credentials.name, extra: credentials.username }).from(credentials)
        .where(and(inArray(credentials.orgId, ids), any(credentials.name, credentials.username, credentials.url, credentials.notes))).limit(50),
      db.select({ id: certificates.id, orgId: certificates.orgId, name: certificates.name, extra: certificates.host }).from(certificates)
        .where(and(inArray(certificates.orgId, ids), any(certificates.name, certificates.host, certificates.subject, certificates.sans, certificates.issuer))).limit(50),
      db.select({ id: documents.id, orgId: documents.orgId, name: documents.name, extra: sql<string | null>`null` }).from(documents)
        .where(and(inArray(documents.orgId, ids), any(documents.name, documents.content))).limit(50),
      db.select({ id: otps.id, orgId: otps.orgId, name: otps.name, extra: otps.account }).from(otps)
        .where(and(inArray(otps.orgId, ids), any(otps.name, otps.issuer, otps.account, otps.notes))).limit(50),
      db.select({ id: items.id, orgId: items.orgId, name: items.name, extra: items.type }).from(items)
        .where(and(inArray(items.orgId, ids), any(items.name, items.searchText))).limit(50),
      db.select({ id: entryNotes.id, kind: entryNotes.kind, entityId: entryNotes.entityId, title: entryNotes.title }).from(entryNotes)
        .where(and(inArray(entryNotes.orgId, ids), any(entryNotes.title, entryNotes.content))).limit(50),
    ]);
    // A note match points at the entry it belongs to, opened on that note.
    const owners = new Map((await labelRefs(ns.map((n) => ({ kind: n.kind, entityId: n.entityId })))).map((l) => [`${l.kind}:${l.entityId}`, l]));
    const noteHits: Hit[] = ns.flatMap((n) => {
      const o = owners.get(`${n.kind}:${n.entityId}`);
      return o && isKind(o.kind) ? [{ kind: o.kind, id: o.entityId, orgId: o.orgId, name: o.name, extra: `Note: ${n.title}`, noteId: n.id }] : [];
    });
    const tag = (rows: Omit<Hit, "kind">[], kind: Kind) => rows.map((r) => ({ ...r, kind }));
    // An ordinary search finds tags too: entries carrying a tag that starts with what was typed, first.
    const typedTag = normaliseTag(q);
    const tagged = typedTag ? await db.select({ kind: entryTags.kind, entityId: entryTags.entityId, tag: entryTags.tag }).from(entryTags)
      .where(and(inArray(entryTags.orgId, ids), ilike(entryTags.tag, `${typedTag.replace(/[\\%_]/g, "\\$&")}%`))).limit(100) : [];
    const tagOf = new Map(tagged.map((t) => [`${t.kind}:${t.entityId}`, t.tag]));
    const tagHits: Hit[] = (await labelRefs(tagged)).filter((l) => isKind(l.kind))
      .map((l) => ({ kind: l.kind as Kind, id: l.entityId, orgId: l.orgId, name: l.name, extra: `#${tagOf.get(`${l.kind}:${l.entityId}`)}` }));
    const seen = new Set(tagHits.map((h) => `${h.kind}:${h.id}`));
    hits = [...tagHits, ...[...tag(a, "assets"), ...tag(c, "credentials"), ...tag(s, "certificates"), ...tag(d, "documents"), ...tag(o, "otp"), ...tag(it.map((r) => ({ ...r, extra: ITEM_TYPES[r.extra ?? ""]?.label ?? r.extra })), "items")].filter((h) => !seen.has(`${h.kind}:${h.id}`)), ...noteHits];
  }
  const matchedOrgs = q.length >= 2 ? orgs.filter((o) => o.name.toLowerCase().includes(q.toLowerCase())) : [];
  return (
    <div className="stack">
      <PageHead eyebrow="Search" title={q ? `Results for "${q}"` : "Search"} />
      {q.length < 2 ? <p className="muted">Type at least two characters in the search box above, or #tag to find tagged entries. Secrets are never searched.</p> : null}
      {matchedOrgs.length ? (
        <section className="card"><div className="card-head"><h2>Organizations</h2></div>
          <table><tbody>{matchedOrgs.map((o) => <tr key={o.id}><td className="primary"><Link href={`/orgs/${o.id}`}>{o.name}</Link></td></tr>)}</tbody></table>
        </section>
      ) : null}
      {q.length >= 2 ? (
        <section className="card">
          {hits.length ? (
            <div className="table-wrap"><table>
              <thead><tr><th>Name</th><th>Type</th><th>Detail</th><th>Organization</th></tr></thead>
              <tbody>{hits.map((h) => (
                <tr key={`${h.kind}-${h.id}-${h.noteId ?? ""}`}>
                  <td className="primary"><Link href={`/orgs/${h.orgId}/${h.kind}/${h.id}${h.noteId ? `?note=${h.noteId}#notes` : ""}`}>{h.name}</Link></td>
                  <td><span className="badge">{ENTITIES[h.kind].singular}</span></td>
                  <td className="mono">{h.extra ?? ""}</td>
                  <td><Link href={`/orgs/${h.orgId}`}>{orgName.get(h.orgId)}</Link></td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : !matchedOrgs.length ? <Empty title="No matches" /> : null}
        </section>
      ) : null}
    </div>
  );
}
