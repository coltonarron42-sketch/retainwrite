import { notFound } from "next/navigation";
import { AccessPanel } from "@/components/admin/access-panel";
import { AdminChrome } from "@/components/admin/admin-chrome";
import { OwnerOverview } from "@/components/admin/owner-overview";
import { listAccessRows, requireAdmin } from "@/lib/admin/access";
import { loadOwnerDashboard } from "@/lib/admin/dashboard";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const admin = await requireAdmin();
  if (!admin) notFound();
  const [rows, overview] = await Promise.all([listAccessRows(), loadOwnerDashboard()]);
  return (
    <AdminChrome title="Access">
      <OwnerOverview data={overview} />
      <AccessPanel rows={rows} selfId={admin.userId} />
    </AdminChrome>
  );
}
