import { requireUser } from "@/lib/auth";
import { PasswordGenerator } from "@/components/PasswordGenerator";
import { PageHead } from "@/components/server";

export const metadata = { title: "Password generator" };

export default async function GeneratorPage() {
  await requireUser();
  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <PageHead eyebrow="Tools" title="Password generator" sub="Generated in your browser. Nothing here is sent to the server." />
      <section className="card card-body"><PasswordGenerator /></section>
    </div>
  );
}
