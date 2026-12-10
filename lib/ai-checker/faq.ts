/** FAQ copy from ai-checker-landing-copy.md and retainwrite-ai-checker-spec.md section 16. */
export const AI_CHECKER_FAQ = [
  {
    question: "Can this tell me whether my paper will be flagged as AI?",
    answer:
      "No. Nobody can promise how another detector or a professor will read your paper, and the scores here are not a chance of being flagged. The checker scores seven writing signals for how strongly each pattern shows up, quotes the lines behind them, and asks questions so you can judge whether the draft sounds like you.",
  },
  {
    question: "Is this an AI detector?",
    answer:
      "It is a coaching tool for people searching for an AI detector for student papers. It rates writing patterns and gives an estimated Professor Pau's Grade against your rubric, or against general writing goals if you leave the rubric blank—estimated, not official. Add your rubric for a far better grade. It does not prove who wrote something, and it does not estimate the probability that AI wrote your text.",
  },
  {
    question: "What are the seven signals?",
    answer:
      "Sentence-length variance, burstiness, vocabulary compared with your own writing, tone consistency, topic sentences, personal specifics, and stock phrases. Each signal gets a 0–100 signal-strength score, and the full report adds a score for each section of your draft. The vocabulary signal needs a voice check first, because it compares your draft with your own writing.",
  },
  {
    question: "What do the scores and labels mean?",
    answer:
      "A signal-strength score from 0 to 100 shows how strongly a writing pattern appears in your text. It is not the chance that AI wrote it. Each signal also reads low, moderate or high. The overall result is one of three labels: 'Reads like you' (0–39), 'A few generic spots' (40–69) or 'Several machine-like patterns' (70–100). A low score is a good outcome, because it means we did not find much of that pattern. Many drafts come back 'reads fine.'",
  },
  {
    question: "Can a checker like this be wrong about my writing?",
    answer:
      "Yes. No tool, including this one, Turnitin or GPTZero, can prove whether AI wrote something. False positives are real, especially for ESL writers and very formal writers. In a 2023 study in Patterns, Liang and colleagues found seven widely used GPT detectors labeled 61.3% of 91 human-written TOEFL essays as AI-generated on average. Treat every score here as a conversation starter, never as proof.",
  },
  {
    question: "Do I need an account, and what is the voice check?",
    answer:
      "You do not need an account or a card to check a draft. You see a free preview right away, and your email unlocks the full report. The optional one-minute voice check is typed, not recorded. It builds a baseline of your own vocabulary, tone and scholarly register so the checker can compare your draft with your real writing. The voice check creates a free account, and it leads into your free first paper, with no card required.",
  },
  {
    question: "What happens to the draft I paste?",
    answer:
      "Drafts aren't stored unless you are signed in and opt in. We never use drafts for training. We analyze your draft in memory to build your report, then discard it. We keep only anonymous numbers, like word count and signal scores, to keep the tool honest and fair. If you enter your email, we email you a copy of your full report; we don't keep the quoted lines on our servers. If you have an account, you can choose to save a report (and, separately, your draft) and delete it anytime. You must be 13 or older to use the tool.",
  },
] as const;