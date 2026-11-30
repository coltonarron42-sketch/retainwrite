import type { OwnerDashboard } from "@/lib/admin/dashboard";

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function when(iso: string | null): string {
  if (!iso) return "not tracked";
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "not tracked";
  return new Date(at).toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

export function OwnerOverview({ data }: { data: OwnerDashboard | null }) {
  if (!data) {
    return (
      <section className="mt-8 space-y-2" aria-label="Overview">
        <h2 className="text-xl font-semibold">Overview</h2>
        <p>Overview: not tracked</p>
      </section>
    );
  }

  return (
    <section className="mt-8 space-y-8" aria-label="Overview">
      <div className="space-y-2">
        <h2 className="text-xl font-semibold">Overview</h2>
        {data.capped ? <p>Lists stop at 1000 rows. Older rows are not in these counts.</p> : null}
      </div>

      <div className="space-y-2">
        <h3 className="text-lg font-semibold">Engagement</h3>
        <p>Papers started: {data.started}</p>
        <p>Papers finished (Ready): {data.finished}</p>
        <p>Papers in progress: {data.inProgress}</p>
        {data.byStatus.length ? (
          <ul>
            {data.byStatus.map((row) => (
              <li key={row.label}>
                In progress, {row.label}: {row.count}
              </li>
            ))}
          </ul>
        ) : (
          <p>No in-progress papers.</p>
        )}
        {data.byStage.length ? (
          <ul>
            {data.byStage.map((row) => (
              <li key={row.stage}>
                In progress at stage {row.stage}: {row.count}
              </li>
            ))}
          </ul>
        ) : null}
        {data.sectionDropOff ? (
          <>
            <p>Last resume section on in-progress papers:</p>
            <ul>
              {data.sectionDropOff.map((row) => (
                <li key={row.key}>
                  {row.key}: {row.count}
                </li>
              ))}
            </ul>
            <p>In-progress papers with no resume section: {data.sectionMissing}</p>
          </>
        ) : (
          <p>Section drop-off: not tracked</p>
        )}
        <p>Accounts that came back on a later day: {data.cameBack}</p>
        {data.cameBackUnknown ? <p>Accounts with no start date: {data.cameBackUnknown}</p> : null}
      </div>

      <div className="space-y-2">
        <h3 className="text-lg font-semibold">Money</h3>
        <p>Paid revenue: {money(data.revenueCents)}</p>
        {data.paidByKind.length ? (
          <ul>
            {data.paidByKind.map((row) => (
              <li key={row.kind}>
                Paid {row.kind}: {row.count} ({money(row.cents)})
              </li>
            ))}
          </ul>
        ) : (
          <p>No paid purchases.</p>
        )}
        <p>Pack credits on paid purchases: {data.packCreditsPurchased}</p>
        <p>Credits remaining: {data.creditsRemaining}</p>
        <p>Credits used: {data.creditsUsed == null ? "not tracked" : data.creditsUsed}</p>
        <p>Unlimited grants on: {data.unlimitedGranted}</p>
        <p>Unlimited active now: {data.unlimitedActive}</p>
      </div>

      <div className="space-y-2">
        <h3 className="text-lg font-semibold">Accounts</h3>
        {data.accounts.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Papers</th>
                  <th className="py-2 pr-3">Furthest stage</th>
                  <th className="py-2 pr-3">Credits left</th>
                  <th className="py-2 pr-3">Unlimited</th>
                  <th className="py-2 pr-3">Ready</th>
                  <th className="py-2 pr-3">In progress</th>
                  <th className="py-2 pr-3">Last activity</th>
                </tr>
              </thead>
              <tbody>
                {data.accounts.map((row) => (
                  <tr key={row.email} className="border-t border-ds-border">
                    <td className="py-2 pr-3">{row.email}</td>
                    <td className="py-2 pr-3">{row.papers}</td>
                    <td className="py-2 pr-3">{row.furthestStage ?? "not tracked"}</td>
                    <td className="py-2 pr-3">{row.creditsRemaining}</td>
                    <td className="py-2 pr-3">{row.unlimited}</td>
                    <td className="py-2 pr-3">{row.ready}</td>
                    <td className="py-2 pr-3">{row.inProgress}</td>
                    <td className="py-2 pr-3">{when(row.lastActivity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No accounts.</p>
        )}
      </div>
    </section>
  );
}
