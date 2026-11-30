import { NextResponse } from "next/server";
import { z } from "zod";
import { listAccessRows, requireAdmin, setAccessByEmail, setCreditsByEmail } from "@/lib/admin/access";

export const runtime = "nodejs";

const bodySchema = z
  .object({
    email: z.string().max(320),
    grant: z.boolean().optional(),
    credits: z.number().int().min(0).max(100000).optional(),
    creditMode: z.enum(["add", "set"]).optional(),
  })
  .refine((body) => body.grant !== undefined || body.credits !== undefined);

function missing() {
  return NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function GET(request?: Request) {
  const admin = await requireAdmin();
  if (!admin) return missing();
  const email = request ? new URL(request.url).searchParams.get("email")?.trim().toLowerCase() ?? "" : "";
  const rows = await listAccessRows();
  const visible = email ? rows.filter((row) => row.email.toLowerCase().includes(email)) : rows;
  return NextResponse.json({ rows: visible });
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
  if (body.grant !== undefined) {
    const result = await setAccessByEmail(body.email, body.grant);
    if (!result.found) return NextResponse.json({ found: false, message: result.message });
  }
  if (body.credits !== undefined) {
    const result = await setCreditsByEmail(body.email, body.credits, body.creditMode ?? "add");
    if (!result.found) return NextResponse.json({ found: false, message: result.message });
    return NextResponse.json({ found: true, credits: result.credits, row: result.row });
  }
  const listed = await listAccessRows();
  const row = listed.find((item) => item.email.toLowerCase() === body.email.trim().toLowerCase()) ?? null;
  return NextResponse.json({ found: true, row });
}
