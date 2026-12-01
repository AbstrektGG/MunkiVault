// Icons people can choose for an entry, grouped for the picker. Client-safe.
import {
  Activity, Antenna, AppWindow, Archive, BadgeCheck, BatteryCharging, Bluetooth, BookOpen, Bookmark, Bot, Box, Boxes, Bug,
  Building, Building2, Cable, Calendar, Camera, CircleAlert, CircleCheck, ClipboardList, Clock, Cloud, CloudCog, CloudUpload,
  Code, Cog, Contact, Container, Cpu, CreditCard, Database, Earth, EthernetPort, Factory, FileCode, FileKey, FileSpreadsheet,
  FileText, Fingerprint, Flag, Flame, Folder, Gauge, GitBranch, Globe, HardDrive, HardDriveDownload, Headphones, Heart,
  HeartPulse, Hospital, Hotel, House, Info, Key, KeyRound, KeySquare, Keyboard, Landmark, Laptop, Layers, Leaf, Lightbulb, Link,
  Lock, LockKeyhole, Mail, Map, MapPin, MemoryStick, MessageSquare, Mic, Monitor, MonitorSmartphone, Moon, Mouse, Network,
  Notebook, Package, Phone, Plug, Power, Printer, RadioTower, Receipt, Rocket, Router, Satellite, ScanFace, School, Server,
  ServerCog, ServerCrash, Settings, Shield, ShieldAlert, ShieldCheck, ShoppingCart, Signal, Siren, Smartphone, Snowflake,
  Speaker, SquareTerminal, Star, Store, Sun, Tablet, Tag, Terminal, Thermometer, Timer, TriangleAlert, Tv, Unlock, Usb, User,
  UserCog, Users, Video, Wallet, Warehouse, Webcam, Wifi, WifiOff, Workflow, Wrench, Zap, type LucideIcon,
} from "lucide-react";

export const ICON_GROUPS: [string, [string, LucideIcon][]][] = [
  ["Devices", [["Server", Server], ["ServerCog", ServerCog], ["ServerCrash", ServerCrash], ["Database", Database], ["HardDrive", HardDrive], ["HardDriveDownload", HardDriveDownload], ["Cpu", Cpu], ["MemoryStick", MemoryStick], ["Monitor", Monitor], ["MonitorSmartphone", MonitorSmartphone], ["Laptop", Laptop], ["Smartphone", Smartphone], ["Tablet", Tablet], ["Tv", Tv], ["Printer", Printer], ["Webcam", Webcam], ["Keyboard", Keyboard], ["Mouse", Mouse], ["Headphones", Headphones], ["Camera", Camera], ["Video", Video], ["Mic", Mic], ["Speaker", Speaker], ["Thermometer", Thermometer], ["BatteryCharging", BatteryCharging], ["Power", Power], ["Plug", Plug], ["Usb", Usb]]],
  ["Network", [["Router", Router], ["Wifi", Wifi], ["WifiOff", WifiOff], ["Network", Network], ["EthernetPort", EthernetPort], ["Cable", Cable], ["Antenna", Antenna], ["RadioTower", RadioTower], ["Satellite", Satellite], ["Signal", Signal], ["Bluetooth", Bluetooth], ["Globe", Globe], ["Earth", Earth], ["Link", Link], ["Zap", Zap]]],
  ["Cloud and software", [["Cloud", Cloud], ["CloudCog", CloudCog], ["CloudUpload", CloudUpload], ["Container", Container], ["Boxes", Boxes], ["Box", Box], ["Package", Package], ["Layers", Layers], ["Workflow", Workflow], ["GitBranch", GitBranch], ["Terminal", Terminal], ["SquareTerminal", SquareTerminal], ["Code", Code], ["AppWindow", AppWindow], ["Bot", Bot], ["Bug", Bug], ["Settings", Settings], ["Cog", Cog], ["Gauge", Gauge], ["Activity", Activity], ["HeartPulse", HeartPulse]]],
  ["Security", [["Shield", Shield], ["ShieldCheck", ShieldCheck], ["ShieldAlert", ShieldAlert], ["Lock", Lock], ["LockKeyhole", LockKeyhole], ["Unlock", Unlock], ["Key", Key], ["KeyRound", KeyRound], ["KeySquare", KeySquare], ["Fingerprint", Fingerprint], ["ScanFace", ScanFace], ["BadgeCheck", BadgeCheck], ["Siren", Siren], ["Timer", Timer]]],
  ["People and places", [["User", User], ["Users", Users], ["UserCog", UserCog], ["Contact", Contact], ["Building", Building], ["Building2", Building2], ["Factory", Factory], ["Store", Store], ["Warehouse", Warehouse], ["House", House], ["Hotel", Hotel], ["School", School], ["Hospital", Hospital], ["MapPin", MapPin], ["Map", Map], ["Mail", Mail], ["Phone", Phone], ["MessageSquare", MessageSquare]]],
  ["Documents and business", [["FileText", FileText], ["FileCode", FileCode], ["FileKey", FileKey], ["FileSpreadsheet", FileSpreadsheet], ["Folder", Folder], ["Archive", Archive], ["BookOpen", BookOpen], ["Notebook", Notebook], ["ClipboardList", ClipboardList], ["Receipt", Receipt], ["CreditCard", CreditCard], ["Landmark", Landmark], ["Wallet", Wallet], ["ShoppingCart", ShoppingCart], ["Calendar", Calendar], ["Clock", Clock]]],
  ["Markers", [["Star", Star], ["Heart", Heart], ["Flag", Flag], ["Bookmark", Bookmark], ["Tag", Tag], ["CircleAlert", CircleAlert], ["TriangleAlert", TriangleAlert], ["CircleCheck", CircleCheck], ["Info", Info], ["Lightbulb", Lightbulb], ["Rocket", Rocket], ["Wrench", Wrench], ["Leaf", Leaf], ["Flame", Flame], ["Snowflake", Snowflake], ["Sun", Sun], ["Moon", Moon]]],
];

export const LIBRARY: Record<string, LucideIcon> = Object.fromEntries(ICON_GROUPS.flatMap(([, list]) => list));
export const isLibraryIcon = (name: unknown): name is string => typeof name === "string" && name in LIBRARY;

// Colours that read well on both light and dark backgrounds.
export const ICON_COLOURS: [string, string][] = [
  ["#2f6690", "Blue"], ["#0f5161", "Teal"], ["#1f7a52", "Green"], ["#6a8f1f", "Olive"], ["#b7791f", "Amber"], ["#c2571a", "Orange"],
  ["#c0392b", "Red"], ["#b0306a", "Pink"], ["#7a4fa0", "Purple"], ["#5b6257", "Grey"],
];
export const isHexColour = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);

export type IconChoice = { icon: string | null; color: string | null; imageId: string | null };

// The string the tree and lists pass around: "img:<id>", or "<base>|<colour>" where base is a
// default icon key or "lib:<Name>".
export function iconSpec(defaultKey: string, choice?: IconChoice | null): string {
  if (!choice) return defaultKey;
  if (choice.imageId) return `img:${choice.imageId}`;
  const base = choice.icon && isLibraryIcon(choice.icon) ? `lib:${choice.icon}` : defaultKey;
  return choice.color && isHexColour(choice.color) ? `${base}|${choice.color}` : base;
}
