import { NextResponse } from "next/server";
import { z } from "zod";
import { assignmentRequirementsSchema } from "@/lib/assignment/schema";
import { getDemoSession } from "@/lib/demo/session-server";
import { hasSupabaseConfig } from "@/lib/env";
import { paperOwnerDenied } from "@/lib/auth/paper-access";

export const runtime = "nodejs";

const turnSchema = z.union([
  z.object({ role: z.literal("student"), text: z.string().max(2000) }),
  z.object({
    role: z.literal("pau"),
    paras: z.array(z.string().max(2000)).max(12),
  }),
]);

const bodySchema = z.object({
  message: z.string().min(1).max(2000),
  pendingAsk: z.enum(["topic", "sources", "length"]).nullable().optional(),
  requirements: assignmentRequirementsSchema,
  sheetExcerpt: z.string().max(8000).optional(),
  history: z.array(turnSchema).max(30).optional(),
});

type Ctx = { params: Promise<{ paperId: string }> };

export async function POST(request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }
  try {
    bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const demo = await getDemoSession();
  if (!demo && hasSupabaseConfig()) {
    const deny = await paperOwnerDenied(paperId);
    if (deny) return deny;
  }

  return NextResponse.json({
    intent: "extra_info",
    reply: "",
    updates: {},
    keepAsNote: true,
    skipAsk: false,
    source: "rules",
  });
}
