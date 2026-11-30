import { NextResponse } from "next/server";
import { z } from "zod";
import { hasSupabaseConfig } from "@/lib/env";
import { loadPaperPortal } from "@/lib/papers/load";
import { exportFilename, studentDocx, studentPaperFromSaved, studentPdf } from "@/lib/papers/student-paper";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ paperId: string }> };

/** Word or PDF of the sentences the student saved. Unfinished sections are left out. */
export async function GET(request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }
  const format = new URL(request.url).searchParams.get("format");
  if (format !== "docx" && format !== "pdf") {
    return NextResponse.json({ error: "Use format=docx or format=pdf" }, { status: 400 });
  }
  if (!hasSupabaseConfig()) {
    return NextResponse.json({ error: "Supabase is not configured" }, { status: 503 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const portal = await loadPaperPortal(user.id, paperId);
  if (!portal) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { data: profile } = await supabase.from("profiles").select("display_name").eq("user_id", user.id).maybeSingle();
  const studentName = typeof profile?.display_name === "string" ? profile.display_name : null;

  const rules = portal.requirements?.formattingRules.value ?? null;
  const style =
    portal.requirements?.citationStyle.value && portal.requirements.citationStyle.value !== "other"
      ? portal.requirements.citationStyle.value
      : portal.requirements?.citationStyleOther || portal.paper.citation_style;
  const paper = studentPaperFromSaved({
    title: portal.paper.title,
    studentName,
    course: portal.requirements?.course.value || portal.paper.course,
    due: portal.requirements?.dueDate.value || portal.paper.due_date,
    citationStyle: style,
    formattingRules: rules,
    assignmentText: [portal.rawText, portal.paper.assignment_prompt ?? ""].filter(Boolean).join("\n"),
    sections: portal.sections.map((section) => ({
      key: section.key,
      title: section.title.replace(/\s+/g, " ").trim(),
      ideas: section.ideas,
      status: section.status,
    })),
    drafts: portal.drafts,
  });
  const bytes = format === "docx" ? studentDocx(paper) : studentPdf(paper);
  const type =
    format === "docx"
      ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      : "application/pdf";
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="${exportFilename(paper.title, format)}"`,
      "Cache-Control": "no-store",
    },
  });
}
