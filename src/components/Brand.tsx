import Link from "next/link";
import { Logo } from "./Logo";

export function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="brand">
      <Logo size={32} />
      <span>Munki<span className="brand-accent">Vault</span></span>
    </Link>
  );
}
