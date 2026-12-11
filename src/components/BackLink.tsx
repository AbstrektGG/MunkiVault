import Link from "next/link";
import { ArrowLeft } from "lucide-react";

// "Back to ..." above a page title, to the page one level up. A link, not browser history, so it goes
// to the same place however the page was reached.
export function BackLink({ href, label }: { href: string; label: string }) {
  return <Link href={href} className="back-link"><ArrowLeft size={14} aria-hidden />Back to {label}</Link>;
}
