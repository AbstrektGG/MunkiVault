import { redirect } from "next/navigation";

// The old settings page is now the Settings tabs.
export default function OldSettings() { redirect("/admin"); }
