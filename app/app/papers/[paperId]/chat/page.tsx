import { notFound } from "next/navigation";
import { PaperChatBridge } from "@/components/papers/paper-chat-bridge";
import { requireUser } from "@/lib/auth/require-user";
import { loadAccountPaper } from "@/lib/papers/load";

type Props = {
  params: Promise<{ paperId: string }>;
  searchParams: Promise<{ mode?: string; section?: string; skeletonSection?: string }>;
};

export default async function PaperChatPage({ params, searchParams }: Props) {
  const { paperId } = await params;
  const query = await searchParams;
  const openCoach =
    query.mode === "coach" || Boolean(query.section) || Boolean(query.skeletonSection);

  const access = await requireUser(`/app/papers/${paperId}/chat`);
  if (access.kind === "user") {
    const loaded = await loadAccountPaper(access.session.id, paperId);
    if (!loaded) notFound();
    return (
      <PaperChatBridge
        paperId={paperId}
        demoMode={false}
        openCoach={openCoach}
        initialPaper={loaded.paper}
        initialRequirements={loaded.requirements}
        initialRawText={loaded.rawText}
        storyAnswer={loaded.storyAnswer}
      />
    );
  }

  return <PaperChatBridge paperId={paperId} demoMode openCoach={openCoach} />;
}
