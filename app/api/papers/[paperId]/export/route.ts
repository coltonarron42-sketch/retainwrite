import { NextResponse } from "next/server";
import { z } from "zod";
import { hasSupabaseConfig } from "@/lib/env";
import { loadPaperPortal } from "@/lib/papers/load";
import { latestSnapshot } from "@/lib/pau-grade/client-view";
import { studentPaperWithPauGrade } from "@/lib/pau-grade/grade-export";
import {
  exportFilename,
  studentDocx,
  studentPaperFromSaved,
  studentPdf,
  studentPlainTextExport,
} from "@/lib/papers/student-paper";
import { formattedExportPaper, formattingChoicesReplay } from "@/lib/flow-checks/formatting";
import { flowFormattingContext } from "@/lib/flow-checks/flow-formatting-context";
import { flowFormattedPortalBuildFlags, isFormattingExportReady } from "@/lib/flow-checks/formatting-stage";
import { parseFlowProgress } from "@/lib/flow-checks/progress";
import { FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import { buildFormattingForPortal } from "@/lib/server/flow-checks/run-formatting";
import { readFlowFormatting } from "@/lib/server/flow-checks/store";
import { readPauGradeHistory } from "@/lib/server/pau-grade/store";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ paperId: string }> };

/** Word or PDF of the sentences the student saved. Unfinished sections are left out. */
export async function GET(request: Request, ctx: Ctx) {
  const { paperId } = await ctx.params;
  if (!z.string().uuid().safeParse(paperId).success) {
    return NextResponse.json({ error: "Invalid paper id" }, { status: 400 });
  }
  const url = new URL(request.url);
  const format = url.searchParams.get("format");
  const withGrade = url.searchParams.get("withGrade") === "1";
  const flowFormatted = url.searchParams.get("flowFormatted") === "1";
  if (format !== "docx" && format !== "pdf" && format !== "plain") {
    return NextResponse.json({ error: "Use format=docx, format=pdf, or format=plain" }, { status: 400 });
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
  if (flowFormatted) {
    const { data: saves } = await supabase
      .from("paper_autosaves")
      .select("field_key, draft_text")
      .eq("paper_id", paperId)
      .eq("user_id", user.id);
    const progressRow = (saves ?? []).find((row) => row.field_key === FLOW_CHECKS_PROGRESS_KEY);
    const progress = parseFlowProgress(progressRow?.draft_text);
    if (!isFormattingExportReady(progress)) {
      return NextResponse.json({ error: "Formatting is not complete yet." }, { status: 409 });
    }
    const formatted = await readFlowFormatting(paperId, user.id);
    if (!formatted?.paper) {
      return NextResponse.json({ error: "Formatted export not ready" }, { status: 404 });
    }
    const assignmentText = [portal.rawText, portal.paper.assignment_prompt ?? ""].filter(Boolean).join("\n");
    const fmtCtx = flowFormattingContext({
      progress,
      requirements: portal.requirements,
      assignmentText,
      formattingRules: portal.requirements?.formattingRules.value ?? null,
      portalCitationStyle: style,
    });
    const applyFlags = flowFormattedPortalBuildFlags(progress, fmtCtx.apply, fmtCtx.style);
    const replay = formattingChoicesReplay(formatted);
    const { formatting: fresh } = await buildFormattingForPortal(portal, studentName, {
      saves: saves ?? [],
      paperId,
      citationOverrides: replay.citationOverrides,
      headingDetailPatches: replay.headingDetailPatches,
      ...applyFlags,
    });
    const paper = formattedExportPaper(formatted, fresh);
    if (format === "plain") {
      return new NextResponse(studentPlainTextExport(paper), {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }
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
  let paper = studentPaperFromSaved({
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
    studentSavedOnly: true,
  });
  if (withGrade) {
    const snapshot = latestSnapshot(await readPauGradeHistory(paperId, user.id));
    if (snapshot) paper = studentPaperWithPauGrade(paper, snapshot);
  }
  if (format === "plain") {
    return new NextResponse(studentPlainTextExport(paper), {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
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
