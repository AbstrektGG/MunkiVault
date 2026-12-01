import type { Metadata } from "next";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "MunkiVault", template: "%s · MunkiVault" },
  description: "IT documentation, credentials and certificate tracking",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // "light" or "dark" when chosen in the user menu; otherwise the system setting decides.
  const theme = (await cookies()).get("mv_theme")?.value;
  return (
    <html lang="en" data-theme={theme === "light" || theme === "dark" ? theme : undefined}>
      <body>{children}</body>
    </html>
  );
}
