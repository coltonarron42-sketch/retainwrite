import { NextResponse } from "next/server";
import { z } from "zod";
import { generateSectionJob } from "@/lib/coaching/section-job-model";
import { sectionPlace } from "@/lib/stage1/assignment-sections";

export const runtime = "nodejs";

const bodySchema = z.object({
  assignmentText: z.string().max(8000).optional(),
  thesis: z.string().max(2000).optional(),
  plan: z.string().max(2000).optional(),
  sections: z
    .array(
      z.object({
        key: z.string().min(1).max(80),
        title: z.string().min(1).max(200),
        previousTitle: z.string().max(200).optional(),
        previousJob: z.string().max(400).optional(),
      }),
    )
    .min(1)
    .max(12),
});

/** One job line per section. The model is used when it answers; otherwise the role line. */
export async function POST(request: Request) {
  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const jobs = await Promise.all(
    body.sections.map(async (section, index) => ({
      key: section.key,
      job: await generateSectionJob({
        title: section.title,
        assignmentText: body.assignmentText,
        thesis: body.thesis,
        plan: body.plan,
        previousTitle: section.previousTitle,
        previousJob: section.previousJob,
        place: sectionPlace(index, body.sections.length),
      }),
    })),
  );
  return NextResponse.json({ jobs });
}
