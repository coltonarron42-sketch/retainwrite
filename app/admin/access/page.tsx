import { notFound } from "next/navigation";
import { AccessPanel } from "@/components/admin/access-panel";
import { listAccessRows, requireAdmin } from "@/lib/admin/access";

export const dynamic = "force-dynamic";

export default async function AdminAccessPage() {
  const admin = await requireAdmin();
  if (!admin) notFound();
  const rows = await listAccessRows();
  return (
    <main className="mx-auto max-w-[720px] px-6 py-12 font-ds-sans">
      <h1 className="font-display text-[32px] font-semibold text-ds-ink">Access</h1>
      <AccessPanel rows={rows} selfId={admin.userId} />
    </main>
  );
}
