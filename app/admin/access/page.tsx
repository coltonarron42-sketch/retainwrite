import { notFound } from "next/navigation";
import { AccessPanel } from "@/components/admin/access-panel";
import { AdminChrome } from "@/components/admin/admin-chrome";
import { listAccessRows, requireAdmin } from "@/lib/admin/access";

export const dynamic = "force-dynamic";

export default async function AdminAccessPage() {
  const admin = await requireAdmin();
  if (!admin) notFound();
  const rows = await listAccessRows();
  return (
    <AdminChrome title="Access">
      <AccessPanel rows={rows} selfId={admin.userId} />
    </AdminChrome>
  );
}
