"use client";

import { usePathname } from "next/navigation";
import { BackLink } from "./BackLink";

// On an organization's own pages (overview and its tabs), back to the Organizations list. Entries and
// folders inside it have their own back link, to the folder they are in.
export function OrgBack({ base }: { base: string }) {
  const path = usePathname();
  const rest = path.startsWith(base) ? path.slice(base.length) : null;
  if (rest === null || !/^(\/(credentials|assets|certificates|documents|otp|items|activity|access|settings))?\/?$/.test(rest)) return null;
  return <BackLink href="/orgs" label="Organizations" />;
}
