import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildOwnerDashboard } from "@/lib/admin/dashboard";

const NOW = Date.parse("2026-06-15T12:00:00.000Z");

describe("owner dashboard", () => {
  it("counts papers, return visits, and paid purchases from stored rows", () => {
    const data = buildOwnerDashboard(
      [
        {
          user_id: "a",
          email: "ada@example.com",
          created_at: "2026-06-01T00:00:00.000Z",
          unlimited_access: true,
          unlimited_until: null,
          paper_credits: 2,
        },
        {
          user_id: "b",
          email: "bea@example.com",
          created_at: "2026-06-14T00:00:00.000Z",
          unlimited_access: true,
          unlimited_until: "2026-06-01T00:00:00.000Z",
          paper_credits: 0,
        },
      ],
      [
        {
          user_id: "a",
          current_stage: 2,
          resume: { screen: "ready", sectionKey: "intro" },
          created_at: "2026-06-01T01:00:00.000Z",
          updated_at: "2026-06-02T01:00:00.000Z",
          funded_by: "pack3",
        },
        {
          user_id: "a",
          current_stage: 2,
          resume: { screen: "stance", sectionKey: "body" },
          created_at: "2026-06-10T01:00:00.000Z",
          updated_at: "2026-06-10T02:00:00.000Z",
        },
        {
          user_id: "b",
          current_stage: 1,
          resume: null,
          created_at: "2026-06-14T01:00:00.000Z",
          updated_at: "2026-06-14T02:00:00.000Z",
        },
      ],
      [
        { kind: "pack3", amount_cents: 1500, status: "paid" },
        { kind: "single", amount_cents: 900, status: "pending" },
        { kind: "audio", amount_cents: 199, status: "paid" },
      ],
      NOW,
    );

    expect(data.signups).toBe(2);
    expect(data.activeThisWeek).toBe(2);
    expect(data.started).toBe(3);
    expect(data.finished).toBe(1);
    expect(data.inProgress).toBe(2);
    expect(data.byStatus).toEqual([
      { label: "Assignment", count: 1 },
      { label: "Research", count: 1 },
    ]);
    expect(data.byStage).toEqual([
      { stage: 1, count: 1 },
      { stage: 2, count: 1 },
    ]);
    expect(data.sectionDropOff).toEqual([{ key: "body", count: 1 }]);
    expect(data.sectionMissing).toBe(1);
    expect(data.cameBack).toBe(1);
    expect(data.cameBackUnknown).toBe(0);
    expect(data.revenueCents).toBe(1699);
    expect(data.packCreditsPurchased).toBe(3);
    expect(data.creditsRemaining).toBe(2);
    expect(data.creditsUsed).toBeNull();
    expect(data.unlimitedGranted).toBe(2);
    expect(data.unlimitedActive).toBe(1);
    expect(data.papers.map((row) => row.status)).toEqual(["Assignment", "Research", "Ready"]);
    expect(data.papers[2]).toMatchObject({ email: "ada@example.com", stage: 2, status: "Ready" });
    expect(data.accounts[0]).toMatchObject({
      email: "ada@example.com",
      signedUp: "2026-06-01T00:00:00.000Z",
      papers: 2,
      furthestStage: 2,
      creditsRemaining: 2,
      unlimited: "on",
      ready: 1,
      inProgress: 1,
    });
    expect(data.accounts[1]).toMatchObject({
      email: "bea@example.com",
      unlimited: "off",
      ready: 0,
      inProgress: 1,
    });
  });

  it("says section drop-off is missing when no resume section is stored", () => {
    const data = buildOwnerDashboard(
      [{ user_id: "a", email: "ada@example.com", paper_credits: 0 }],
      [{ user_id: "a", current_stage: 2, resume: { screen: "stance" } }],
      [],
      NOW,
    );
    expect(data.sectionDropOff).toBeNull();
    expect(data.cameBackUnknown).toBe(1);
  });

  it("stays on the admin page and out of student screens", () => {
    const page = readFileSync("app/admin/page.tsx", "utf8");
    expect(page).toContain("requireAdmin");
    expect(page).toContain("notFound()");
    expect(page).toContain("OwnerOverview");
    const overview = readFileSync("components/admin/owner-overview.tsx", "utf8");
    expect(overview).toContain("Search by email");
    expect(overview).toContain("Signups:");
    expect(overview).toContain("Active this week:");
    expect(overview).toContain("Papers Ready:");
    expect(readFileSync("components/admin/owner-overview.tsx", "utf8")).not.toContain("createServiceRoleClient");
    const student = [
      "components/app/dashboard.tsx",
      "components/app/new-paper-flow.tsx",
      "components/marketing/site-header.tsx",
      "app/app/layout.tsx",
      "app/app/page.tsx",
      "app/page.tsx",
    ]
      .map((path) => readFileSync(path, "utf8"))
      .join("\n");
    expect(student).not.toContain("OwnerOverview");
    expect(student).not.toContain('href="/admin"');
  });
});
