"use client";

import { useState } from "react";
import { Star } from "lucide-react";
import { toggleFavouriteAction } from "@/app/extras-actions";
import { toast } from "../commands";

export function FavouriteButton({ orgId, kind, id, initial }: { orgId: string; kind: string; id: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  return (
    <button type="button" className={`btn fav-btn${on ? " on" : ""}`} aria-pressed={on} title={on ? "Remove from favourites" : "Add to favourites"}
      onClick={async () => {
        setOn(!on);
        const r = await toggleFavouriteAction(orgId, kind, id);
        if (r.error) { setOn(on); toast(r.error, "error"); } else setOn(Boolean(r.favourite));
      }}>
      <Star size={15} />{on ? "Favourite" : "Add to favourites"}
    </button>
  );
}
