"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Star, X } from "lucide-react";
import { CATALOG, CATALOG_CATEGORIES, DEFAULT_FAVOURITES, type CatalogEntry } from "@/lib/entities";
import { catalogHref, readFavourites, writeFavourites } from "./commands";
import { EntryIcon } from "./icons";

type Target = { orgId: string; folderId: string | null };

// "Add entry": every entry type grouped by category, with search and favourites.
export function AddEntryPicker() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [category, setCategory] = useState<string>("All");
  const [query, setQuery] = useState("");
  const [favs, setFavs] = useState<string[]>(DEFAULT_FAVOURITES);

  useEffect(() => {
    const onOpen = (e: Event) => {
      setTarget((e as CustomEvent).detail as Target);
      setQuery(""); setCategory("All"); setFavs(readFavourites(DEFAULT_FAVOURITES));
      dialog.current?.showModal();
    };
    window.addEventListener("mv:add-entry", onOpen);
    return () => window.removeEventListener("mv:add-entry", onOpen);
  }, []);

  const q = query.trim().toLowerCase();
  const visible = useMemo(() => CATALOG.filter((c) =>
    (category === "All" || (category === "Favourites" ? favs.includes(c.id) : c.category === category)) &&
    (!q || `${c.label} ${c.category} ${c.description}`.toLowerCase().includes(q))), [category, favs, q]);
  const groups = CATALOG_CATEGORIES.map((cat) => [cat, visible.filter((c) => c.category === cat)] as const).filter(([, l]) => l.length);
  const counts = (cat: string) => cat === "All" ? CATALOG.length : cat === "Favourites" ? favs.length : CATALOG.filter((c) => c.category === cat).length;

  const choose = (c: CatalogEntry) => {
    if (!target) return;
    dialog.current?.close();
    router.push(catalogHref(c, target.orgId, target.folderId));
  };
  const toggleFav = (id: string) => {
    const next = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id];
    setFavs(next); writeFavourites(next);
  };

  return (
    <dialog ref={dialog} className="modal picker" onClose={() => setTarget(null)} onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
      {target ? (
        <div className="picker-body">
          <nav className="picker-cats" aria-label="Categories">
            {["All", "Favourites", ...CATALOG_CATEGORIES].map((cat) => (
              <button key={cat} type="button" aria-pressed={category === cat} onClick={() => setCategory(cat)}>
                <span>{cat}</span><span className="count">{counts(cat)}</span>
              </button>
            ))}
          </nav>
          <div className="picker-main">
            <div className="picker-head">
              <div className="tree-search" style={{ flex: 1 }}>
                <Search size={14} aria-hidden />
                <input type="search" autoFocus placeholder="Search entry types" aria-label="Search entry types" value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && visible[0]) { e.preventDefault(); choose(visible[0]); } }} />
              </div>
              <button type="button" className="btn btn-ghost btn-icon" aria-label="Close" onClick={() => dialog.current?.close()}><X size={16} /></button>
            </div>
            <div className="picker-list">
              {groups.length ? groups.map(([cat, list]) => (
                <section key={cat}>
                  <h3>{cat}</h3>
                  <div className="picker-grid">
                    {list.map((c) => (
                      <div key={c.id} className="picker-item">
                        <button type="button" className="picker-choose" onClick={() => choose(c)}>
                          <EntryIcon icon={c.icon} size={26} />
                          <span><strong>{c.label}</strong><span className="muted small">{c.description}</span></span>
                        </button>
                        <button type="button" className={`picker-star${favs.includes(c.id) ? " on" : ""}`} onClick={() => toggleFav(c.id)}
                          aria-pressed={favs.includes(c.id)} aria-label={`${favs.includes(c.id) ? "Remove" : "Add"} ${c.label} ${favs.includes(c.id) ? "from" : "to"} favourites`}>
                          <Star size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )) : <div className="empty"><strong>{category === "Favourites" ? "No favourites yet. Star an entry type to add it." : "No matching entry types"}</strong></div>}
            </div>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
