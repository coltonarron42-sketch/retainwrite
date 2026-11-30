import { NextResponse } from "next/server";
import { z } from "zod";
import { listAccessRows, requireAdmin, setAccessByEmail } from "@/lib/admin/access";

export const runtime = "nodejs";

const bodySchema = z.object({
  email: z.string().max(320),
  grant: z.boolean(),
});

function missing() {
  return NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function GET() {
  const admin = await requireAdmin();
  if (!admin) return missing();
  const rows = await listAccessRows();
  return NextResponse.json({ rows });
}

export async function POST(request: Request) {
  const admin = await requireAdmin();
  if (!admin) return missing();
  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const result = await setAccessByEmail(body.email, body.grant);
  if (!result.found) return NextResponse.json({ found: false, message: result.message });
  return NextResponse.json({ found: true, row: result.row });
}
