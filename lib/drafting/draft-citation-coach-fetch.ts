// SOP: coaching only, never generate submission text

/** Fire citation-coach after a successful sentence commit (drafting nudge). */
export function fetchDraftCitationCoach(input: {
  paperId: string;
  sectionKey: string;
  sentence: string;
  onMessage: (message: string) => void;
  fetchImpl?: typeof fetch;
}): void {
  const fetchFn = input.fetchImpl ?? fetch;
  void fetchFn(`/api/papers/${input.paperId}/draft/citation-coach`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sectionKey: input.sectionKey, sentence: input.sentence }),
  })
    .then(async (coachRes) => {
      if (!coachRes.ok) return;
      const data = (await coachRes.json()) as { message?: string | null };
      const message = data.message?.trim();
      if (message) input.onMessage(message);
    })
    .catch(() => undefined);
}