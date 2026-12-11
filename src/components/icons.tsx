import { LIBRARY } from "@/lib/icon-library";
import {
  AppWindow, BatteryCharging, Boxes, BrickWall, Building2, Cloud, EthernetPort, FileBadge, FileText, Folder, Globe,
  HardDrive, KeyRound, Timer, Laptop, Lock, MapPin, Monitor, Network, Printer, Router, Server, ServerCog, Shield, Wifi, Box,
  BellRing, CreditCard, Contact, FileKey, Fingerprint, KeySquare, Landmark, Mail, ShieldCheck, SquareAsterisk, SquareTerminal, Ticket, Database,
  type LucideIcon,
} from "lucide-react";
import { withBase } from "@/lib/base-path";

const FOLDER: Record<string, LucideIcon> = {
  folder: Folder, site: MapPin, servers: Server, virtual: Boxes, network: Network, firewall: BrickWall,
  switches: EthernetPort, wireless: Wifi, storage: HardDrive, workstations: Monitor, printers: Printer,
  ups: BatteryCharging, vpn: Lock, cloud: Cloud, passwords: KeyRound, documents: FileText,
};

// Entry icons: systems use their type, the other kinds have one icon each.
const ENTRY: Record<string, LucideIcon> = {
  server: Server, workstation: Monitor, laptop: Laptop, vm: ServerCog, firewall: Shield, switch: EthernetPort,
  router: Router, access_point: Wifi, storage: HardDrive, printer: Printer, ups: BatteryCharging, cloud: Cloud,
  application: AppWindow, website: Globe, other: Box,
  credential: KeyRound, certificate: FileBadge, document: FileText, otp: Timer,
  "item:api_key": KeySquare, "item:secret": SquareAsterisk, "item:connection_string": Database, "item:azure_sp": Cloud,
  "item:web_login": Globe, "item:ssh_key": FileKey, "item:pgp_key": Fingerprint, "item:jwt": ShieldCheck,
  "item:software_license": Ticket, "item:domain": Globe, "item:wifi": Wifi, "item:email_account": Mail, "item:alarm_code": BellRing,
  "item:bank": Landmark, "item:credit_card": CreditCard, "item:contact": Contact, "item:vpn": Lock, "item:script": SquareTerminal,
  folder: Folder,
};

export function FolderIcon({ icon, size = 16 }: { icon: string; size?: number }) {
  const Icon = FOLDER[icon] ?? Folder;
  return <Icon size={size} className={`ico ico-folder ico-folder-${icon}`} aria-hidden />;
}

export function EntryIcon({ icon: spec, size = 16 }: { icon: string; size?: number }) {
  // Custom icons: an uploaded image, or a library icon and/or a colour (see iconSpec).
  if (spec.startsWith("img:")) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={withBase(`/api/icons/${spec.slice(4)}`)} width={size} height={size} alt="" className="ico ico-img" />;
  }
  const [icon, colour] = spec.split("|");
  if (icon.startsWith("lib:") || colour) {
    const Custom = icon.startsWith("lib:") ? LIBRARY[icon.slice(4)] ?? Box : ENTRY[icon] ?? Box;
    return <Custom size={size} className="ico" style={colour ? { color: colour } : undefined} aria-hidden />;
  }
  const Icon = ENTRY[icon] ?? Box;
  const tone = icon === "folder" ? "folder" : icon.startsWith("item:") ? itemTone(icon.slice(5)) : icon === "otp" ? "otp" : icon === "credential" ? "key" : icon === "certificate" ? "cert" : icon === "document" ? "doc" : "system";
  return <Icon size={size} className={`ico ${tone === "folder" ? "ico-folder" : `ico-${tone}`}`} aria-hidden />;
}

export function OrgIcon({ kind, size = 16 }: { kind: string; size?: number }) {
  return <Building2 size={size} className={`ico ${kind === "internal" ? "ico-internal" : "ico-org"}`} aria-hidden />;
}

export const entryIconKey = (kind: string, row: Record<string, unknown>) =>
  kind === "assets" ? String(row.type ?? "other") : kind === "credentials" ? "credential" : kind === "certificates" ? "certificate" : kind === "otp" ? "otp" : kind === "items" ? `item:${row.type}` : "document";

// Colour family for an item type's icon.
function itemTone(type: string) {
  if (["api_key", "secret", "connection_string", "azure_sp", "web_login", "email_account", "bank", "credit_card", "alarm_code", "wifi"].includes(type)) return "key";
  if (["ssh_key", "pgp_key", "jwt"].includes(type)) return "cert";
  if (type === "contact" || type === "script" || type === "software_license") return "doc";
  return "system";
}
