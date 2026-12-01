import { notFound, redirect } from "next/navigation";
import { StageShell } from "@/components/stages/stage-shell";
import { requireUser } from "@/lib/auth/require-user";
import { loadAccountPaper } from "@/lib/papers/load";
import { parkPaperReady } from "@/lib/papers/park-ready";
import { laterStageExit } from "@/lib/papers/resume";

type Props = {
  params: Promise<{ paperId: string; n: string }>;
};

export default async function StagePage({ params }: Props) {
  const { paperId, n } = await params;
  const stage = Number(n);
  if (!Number.isInteger(stage) || stage < 1 || stage > 6) notFound();

  const access = await requireUser(`/app/papers/${paperId}/stage/${stage}`);
  const parked = laterStageExit(stage);
  if (parked) {
    if (access.kind === "user") {
      const ready = await parkPaperReady(access.session.id, paperId);
      if (!ready) notFound();
    }
    redirect(parked.href);
  }
  if (access.kind === "user") {
    const loaded = await loadAccountPaper(access.session.id, paperId);
    if (!loaded) notFound();
    // Stages 1 and 2 only. A past stage opens read-only. Opening the URL does not move the paper.
    return (
      <StageShell
        paperId={paperId}
        stage={stage}
        demoMode={false}
        initialPaper={loaded.paper}
        initialRequirements={loaded.requirements}
        initialRawText={loaded.rawText}
        storyAnswer={loaded.storyAnswer}
      />
    );
  }

  return <StageShell paperId={paperId} stage={stage} demoMode />;
}
