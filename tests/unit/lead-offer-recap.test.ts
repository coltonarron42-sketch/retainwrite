import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chatEntry, entriesFromTranscript, persistedCoachingLog, parseChatLog, serializeChatLog, logicCardText, settleLogicCards, stampLogicAlert, transcriptAnchorId } from "@/lib/coaching/chat-log";
import { LEAD_OFFER, confusionSign, explicitLeadAsk, leadOfferReply, leadTrigger } from "@/lib/coaching/leadOffer";
import { RECAP_ASK, lockAdvance, lockSave, recapChoice, recapDeeperLines, recapTeachFor, sectionRecapLines } from "@/lib/coaching/sectionRecap";
import { sectionLockTransition } from "@/lib/coach/welcome-back";
import { LOGIC_ALERT_LABEL, LOGIC_STRONG_DETAIL, LOGIC_STRONG_HEADLINE } from "@/lib/coaching/logicCheck";
import { withoutAlertReadBack } from "@/lib/coaching/probeLogic";
import {
  stampLineIds as assignLineIds,
  combineTranscript as mergeTranscript,
} from "@/lib/chat/loop-steps";
import { stanceTurnParas } from "@/components/stages/loop/stance-chat";

describe("research leads on demand", () => {
  it("does not treat a usable idea as a trigger", () => {
    const idea = "The WPA put millions of people to work on public projects.";
    expect(leadTrigger({ kind: "body", text: idea, offerShown: false, warmUpThisTurn: false })).toBe("none");
    expect(confusionSign(idea)).toBe(false);
  });

  it("shows the batch on an explicit ask, including intro and conclusion", () => {
    expect(explicitLeadAsk("Can you show me some research leads?")).toBe(true);
    expect(leadTrigger({ kind: "intro", text: "Show me sources for this", offerShown: false, warmUpThisTurn: false })).toBe("batch");
    expect(leadTrigger({ kind: "conclusion", text: "I need examples", offerShown: true, warmUpThisTurn: false })).toBe("batch");
    expect(leadTrigger({ kind: "body", text: "Help me find something to write about", offerShown: false, warmUpThisTurn: false })).toBe("batch");
  });

  it("offers once on confusion for a body section, and never stacks it on a warm-up", () => {
    expect(leadTrigger({ kind: "body", text: "idk", offerShown: false, warmUpThisTurn: true })).toBe("none");
    expect(leadTrigger({ kind: "body", text: "I don't know", offerShown: false, warmUpThisTurn: false })).toBe("offer");
    expect(leadTrigger({ kind: "body", text: "", offerShown: false, warmUpThisTurn: false })).toBe("offer");
    expect(leadTrigger({ kind: "body", text: "idk", offerShown: true, warmUpThisTurn: false })).toBe("none");
    expect(LEAD_OFFER).toContain("Want the leads?");
  });

  it("does not offer on confusion for the intro or the conclusion", () => {
    expect(leadTrigger({ kind: "intro", text: "idk", offerShown: false, warmUpThisTurn: false })).toBe("none");
    expect(leadTrigger({ kind: "conclusion", text: "I have no idea", offerShown: false, warmUpThisTurn: false })).toBe("none");
  });

  it("clears stale logic buttons once an unsure reply is on screen", () => {
    const chat = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
    expect(chat).toContain('kind === "logic_result" && r && !asideHere');
    expect(chat).toContain("{r.reason}");
  });

  it("reads a yes as accept and a no or a real idea as leaving the offer", () => {
    expect(leadOfferReply("Yes")).toBe("accept");
    expect(leadOfferReply("no thanks")).toBe("decline");
    expect(leadOfferReply("The WPA put people to work on roads and schools.")).toBe("idea");
  });
});

describe("section recap placement", () => {
  it("uses each section's taught concept, and skips a placeholder", () => {
    const intro = recapTeachFor({
      concept: "transformational leadership",
      title: "Introduction",
      job: "The introduction hooks the reader and states the claim.",
    });
    const body = recapTeachFor({
      concept: "servant leadership",
      title: "Relief and the WPA",
      job: "This part develops one piece of the argument.",
    });
    const introLines = sectionRecapLines(intro!);
    const bodyLines = sectionRecapLines(body!);
    expect(introLines[0]).toContain("shared vision");
    expect(bodyLines[0]).toContain("Listening before deciding");
    expect(introLines[0]).not.toBe(bodyLines[0]);
    expect(introLines[0]).not.toContain("A clear definition in your words");
    expect(introLines.at(-1)).toBe(RECAP_ASK);
    expect(bodyLines.at(-1)).toBe(RECAP_ASK);
    expect(introLines.join(" ") + bodyLines.join(" ")).not.toMatch(/assigned concept/i);
    expect(recapTeachFor({ concept: "the assigned concept", title: "Relief and the WPA", job: "Show the program." })).toBeNull();
    expect(recapTeachFor({ concept: null, title: "Conclusion", job: "Close the paper." })).toBeNull();
    expect(recapTeachFor({ concept: "Federal power", title: "Introduction", job: "Open the paper." })).toBeNull();
  });

  it("builds a recap from the lesson stored on the session, not the placeholder concept", () => {
    const stored = JSON.parse(JSON.stringify({
      assignmentText: "Explain how the New Deal expanded federal power.",
      extraction: { lesson: { concepts: [{ term: "the assigned concept", rubricRef: "lesson_concept" }] } },
      sections: [
        { key: "intro", title: "Introduction", kind: "intro", concept: null, mode: "lesson", needs: "Open the paper.", taught: null },
        {
          key: "body",
          title: "Relief and the WPA",
          kind: "body",
          concept: "the assigned concept",
          mode: "lesson",
          needs: "Show one program.",
          taught: {
            concept: "servant leadership",
            parts: ["Listening before deciding", "Putting the team's needs first", "Helping other people grow"],
            definition: "A way of leading that puts other people's growth and needs ahead of the leader's status.",
          },
        },
      ],
    })) as {
      assignmentText: string;
      sections: { title: string; concept: string | null; needs: string; taught: { concept: string; parts: string[]; definition: string } | null }[];
    };
    const intro = stored.sections[0]!;
    const body = stored.sections[1]!;
    expect(recapTeachFor({ concept: intro.concept, title: intro.title, job: intro.needs, taught: intro.taught })).toBeNull();
    const recap = recapTeachFor({
      concept: body.concept,
      title: body.title,
      job: body.needs,
      taught: body.taught,
      assignment: stored.assignmentText,
    });
    const lines = sectionRecapLines(recap!);
    expect(lines[0]).toMatch(/servant leadership/i);
    expect(lines[0]).toContain("Listening before deciding");
    expect(lines.at(-1)).toBe(RECAP_ASK);
    expect(lines.join(" ")).not.toMatch(/assigned concept/i);
    expect(lines.join(" ")).not.toContain("A clear definition in your words");
    const fromPick = recapTeachFor({
      concept: "the assigned concept",
      title: "Relief and the WPA",
      job: "Show one program.",
      decision: { pick: "servant leadership", answer: "" },
    });
    expect(fromPick?.concept).toBe("servant leadership");
    expect(sectionRecapLines(fromPick!).at(-1)).toBe(RECAP_ASK);
  });

  it("a skipped mid-section recap reloads on the next section", () => {
    const step = lockAdvance({ hasRecap: false, target: "section", active: 0, nextIndex: 1 });
    const saved = lockSave(step, "intro");
    expect(saved.activeIndex).toBe(1);
    expect(saved.activeIndex).not.toBe(0);
    expect(saved.openPapers).toBe(false);
    expect(saved.resume).toBeNull();
    expect(sectionLockTransition("Relief and the WPA")).toBe("Next stop: Relief and the WPA.");
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    const body = loop.slice(loop.indexOf("async function continueAfterLogic"), loop.indexOf("function continueProductStage"));
    expect(body).toContain("activeIndex: save.activeIndex");
    expect(body).not.toContain("activeIndex: active");
  });

  it("a skipped last-section recap marks Ready and opens My Papers", () => {
    const step = lockAdvance({ hasRecap: false, target: "outline", active: 2, nextIndex: 2 });
    const saved = lockSave(step, "conclusion");
    expect(saved.openPapers).toBe(true);
    expect(saved.resume).toEqual({ stage: 2, sectionKey: "conclusion", screen: "ready" });
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    const body = loop.slice(loop.indexOf("async function continueAfterLogic"), loop.indexOf("function continueProductStage"));
    expect(body).toContain("save.openPapers");
    expect(body).toContain("save.resume ?? resumeObj");
    expect(body).not.toContain('router.push("/app")');
    expect(body).toContain("enterDraftingInChat()");
    expect(loop).toContain("Opening My Papers");
    expect(body).toContain("openMyPapers");
    const papers = body.slice(body.indexOf("openMyPapers({"), body.indexOf("});", body.indexOf("openMyPapers({")) + 3);
    expect(papers).toContain("beforePush:");
    expect(body.indexOf("if (save.openPapers")).toBeLessThan(body.indexOf("openMyPapers({"));
  });

  it("makes line 1 sentence-case and line 2 the concept card, not the assignment", () => {
    const job = "This part develops one piece of the argument.";
    const card = recapTeachFor({ concept: "servant leadership", title: "Body", job })!;
    const fromJob = sectionRecapLines(card);
    expect(fromJob[0]?.[0]).toBe(fromJob[0]?.[0]?.toUpperCase());
    expect(fromJob[0]).toMatch(/^Servant leadership covers /);
    expect(fromJob[1]).toBe("A way of leading that puts other people's growth and needs ahead of the leader's status.");
    expect(fromJob[1]).not.toBe(job);
    const fromSheet = sectionRecapLines(
      recapTeachFor({
        concept: "servant leadership",
        title: "Body",
        job,
        assignment: "The servant leadership section is where the professor checks that the thesis is explicit. The rest of the prompt is a long list of sources, formatting rules, and due dates that must not become the recap.",
      })!,
    );
    expect(fromSheet[1]).toBe(fromJob[1]);
    expect(fromSheet[1]).not.toContain("professor checks");
    expect(fromSheet[1]).not.toContain("due dates");
    expect(fromSheet.at(-1)).toBe(RECAP_ASK);
  });

  it("does not emit generic rubric headings or the assigned-concept placeholder", () => {
    expect(
      sectionRecapLines({
        concept: "the assigned concept",
        job: "Show it.",
        parts: ["A clear definition in your words", "A few visible qualities", "A moment where it shows up"],
        definition: "the assigned concept is the idea",
        why: null,
        general: true,
      }),
    ).toEqual([]);
    expect(recapDeeperLines({
      concept: "the assigned concept",
      job: "Show it.",
      parts: ["A clear definition in your words"],
      definition: "the assigned concept is the idea",
      why: null,
      general: true,
    }).join(" ")).not.toMatch(/assigned concept/i);
  });

  it("teaches on go deeper, and a question is not a silent skip", () => {
    expect(recapChoice("ready for the next section")).toBe("next");
    expect(recapChoice("skip")).toBe("next");
    expect(recapChoice("go deeper on the concept")).toBe("deeper");
    expect(recapChoice("What does federal power mean here?")).toBe("teach");
    const deeper = recapDeeperLines(recapTeachFor({ concept: "servant leadership", title: "Body", job: "This part develops one piece of the argument." })!);
    expect(deeper[0].length).toBeGreaterThan(20);
    expect(deeper.some((line) => line.includes("Listening before deciding"))).toBe(true);
    expect(deeper.at(-1)).toMatch(/\?$/);
    expect(deeper.join(" ")).not.toContain("name its parts");
    expect(deeper.join(" ")).not.toMatch(/assigned concept/i);
  });

  it("sends the last section to My Papers as Ready", () => {
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    const choice = loop.slice(loop.indexOf("function onRecapChoice"), loop.indexOf("async function onNamedSections"));
    expect(choice).toContain('screen: "ready"');
    expect(choice).not.toContain('router.push("/app")');
    expect(choice).toContain("enterDraftingInChat()");
    expect(loop).toContain("recapTeachFor");
    expect(loop).not.toContain("section.concept || section.title");
    expect(loop).toContain("Back to ${sectionInSentence(section.title)}. Your call is below.");
  });
});

describe("red card log leftovers", () => {
  it("drops the confirm read-back from a strong card and keeps one moderate line", () => {
    const reason = "The sky is green doesn't prove the New Deal expanded federal power.";
    const moderateReason = "Claims about everyone are hard to back up.";
    const strong = logicCardText({ tier: "strong", reason })!;
    const moderate = logicCardText({ tier: "moderate", reason: moderateReason })!;
    const confirm = `Your note: ${reason} Are you comfortable moving forward with this?`;
    const live = [
      chatEntry("you", "The sky is green and that proves the New Deal expanded federal power.", "sky", "intro")!,
      chatEntry("pau", confirm, "confirm", "intro")!,
      chatEntry("pau", "Okay, real talk before you keep going: " + moderateReason, "mod-live", "intro")!,
      chatEntry("pau", "Your paper, your call.", "writer", "intro")!,
      chatEntry("pau", moderate, "mod-canon", "intro")!,
    ];
    const shown = settleLogicCards(live, [
      { sectionKey: "intro", text: strong },
      { sectionKey: "intro", text: moderate },
    ]);
    expect(shown.some((entry) => entry.text.includes("comfortable moving forward"))).toBe(false);
    expect(shown.filter((entry) => entry.text === moderate || entry.text.includes("real talk") || entry.text === "Your paper, your call.")).toHaveLength(1);
    expect(shown.filter((entry) => entry.text === moderate)).toHaveLength(1);
    const again = settleLogicCards(parseChatLog(serializeChatLog(shown)), [
      { sectionKey: "intro", text: strong },
      { sectionKey: "intro", text: moderate },
    ]);
    expect(again.map((entry) => entry.text)).toEqual(shown.map((entry) => entry.text));
  });

  it("keeps Your note off the red card across two reloads after a moderate card", () => {
    const reason = "The sky is green doesn't prove the New Deal expanded federal power.";
    const strong = logicCardText({ tier: "strong", reason })!;
    const moderate = logicCardText({ tier: "moderate", reason: "Claims about everyone are hard to back up." })!;
    const confirm = `Your note: ${reason} Are you comfortable moving forward with this?`;
    const transcript = [
      { who: "you", text: "The sky is green and that proves the New Deal expanded federal power.", k: "intro" },
      { who: "pau", text: confirm, k: "intro" },
      { who: "pau", text: strong, k: "intro" },
      { who: "you", text: "The New Deal worked because everyone got a job.", k: "body" },
      { who: "pau", text: moderate, k: "body" },
    ];
    const first = persistedCoachingLog({
      transcript,
      cards: [
        { sectionKey: "intro", text: strong },
        { sectionKey: "body", text: moderate },
      ],
    });
    expect(first.some((entry) => /comfortable moving forward/i.test(entry.text))).toBe(false);
    const second = persistedCoachingLog({
      earlier: parseChatLog(serializeChatLog(first)),
      transcript,
      cards: [{ sectionKey: "body", text: moderate }],
    });
    expect(second.some((entry) => /comfortable moving forward/i.test(entry.text))).toBe(false);
    expect(second.some((entry) => entry.text.includes(LOGIC_STRONG_HEADLINE))).toBe(true);
    const third = persistedCoachingLog({
      earlier: parseChatLog(serializeChatLog(second)),
      transcript,
      cards: [{ sectionKey: "body", text: moderate }],
    });
    expect(third.some((entry) => /comfortable moving forward/i.test(entry.text))).toBe(false);
    expect(third.some((entry) => entry.text.includes(LOGIC_STRONG_HEADLINE))).toBe(true);
  });

  it("after Continue anyway a new claim gets a Pau reply and the alert stays anchored", () => {
    const sky = "The sky is green and that proves the New Deal expanded federal power.";
    const nextClaim = "The New Deal worked because everyone got a job and that shows the change.";
    const strongReason = "The sky is green doesn't prove the New Deal expanded federal power.";
    const moderateReason = "Claims about everyone are hard to back up.";
    const strong = logicCardText({ tier: "strong", reason: strongReason })!;
    const moderate = logicCardText({ tier: "moderate", reason: moderateReason })!;
    expect(strong).toContain(LOGIC_ALERT_LABEL);
    expect(strong).toContain(LOGIC_STRONG_HEADLINE);
    expect(strong).toContain(LOGIC_STRONG_DETAIL);
    const firstTranscript = assignLineIds([{ who: "you", text: sky, k: "intro" }]);
    const anchor = transcriptAnchorId(firstTranscript, "intro");
    const alert = stampLogicAlert(null, { tier: "strong", reason: strongReason }, anchor);
    expect(alert?.anchorId).toBe(firstTranscript[0]?.id);
    expect(alert?.anchorId).not.toMatch(/^t:intro:\d+$/);
    const kept = stampLogicAlert(alert, { tier: "moderate", reason: moderateReason }, "t:intro:2");
    expect(kept).toEqual(alert);
    const readBack = `Your note: ${nextClaim} Are you comfortable moving forward with this?`;
    const written = withoutAlertReadBack(
      [
        { who: "pau", text: readBack },
        { who: "you", text: nextClaim },
      ],
      true,
    );
    expect(written.map((line) => line.text)).toEqual([nextClaim]);
    const transcript = mergeTranscript(firstTranscript, [
      { who: "pick", text: "Continue anyway", k: "intro" },
      { who: "you", text: nextClaim, k: "intro" },
    ]);
    expect(transcript.find((line) => line.text === sky)?.id).toBe(anchor);
    const cards = [
      { sectionKey: "intro", text: strong, anchorId: alert!.anchorId },
      { sectionKey: "intro", text: moderate },
    ];
    const first = persistedCoachingLog({ transcript, cards });
    const reply = stanceTurnParas("logic_result", {
      section: { key: "intro", title: "Introduction", needs: "", mode: "lesson", status: "open", concept: null, teachAspect: null, chosenLead: null, logic: { result: { tier: "moderate", reason: moderateReason, alternativeAngles: [] } } },
      card: null,
      mirrorAsk: "",
      activeTrigger: null,
    });
    expect(reply.join(" ")).toMatch(/thought before you move on|real talk|wrinkle|second look/i);
    expect(reply.join(" ")).toContain(moderateReason);
    const alertAt = first.findIndex((entry) => entry.text.includes(LOGIC_STRONG_HEADLINE));
    const skyAt = first.findIndex((entry) => entry.text === sky);
    const claimAt = first.findIndex((entry) => entry.text === nextClaim);
    const replyAt = first.findIndex((entry) => entry.text === moderate);
    expect(alertAt).toBe(skyAt + 1);
    expect(claimAt).toBeGreaterThan(alertAt);
    expect(replyAt).toBeGreaterThan(claimAt);
    const second = persistedCoachingLog({ earlier: parseChatLog(serializeChatLog(first)), transcript, cards });
    const third = persistedCoachingLog({ earlier: parseChatLog(serializeChatLog(second)), transcript, cards });
    expect(third.findIndex((entry) => entry.text.includes(LOGIC_STRONG_HEADLINE))).toBe(third.findIndex((entry) => entry.text === sky) + 1);
    expect(third.findIndex((entry) => entry.text === moderate)).toBeGreaterThan(third.findIndex((entry) => entry.text === nextClaim));
    expect(third.some((entry) => /comfortable moving forward/i.test(entry.text))).toBe(false);
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    expect(loop).toContain("stampLogicAlert");
    expect(loop).toContain("const loopStep = step.loopStep");
    expect(loop).not.toContain("keepRedAlert");
    expect(loop).not.toContain("keepAlert");
  });

  it("keeps the alert anchor after the transcript is trimmed to the last 80 lines", () => {
    const sky = "The sky is green and that proves the New Deal expanded federal power.";
    const strong = logicCardText({ tier: "strong", reason: "The sky is green doesn't prove the New Deal expanded federal power." })!;
    const head = Array.from({ length: 70 }, (_, i) => ({ k: "intro", who: "pau" as const, text: `Earlier coaching line ${i} for this section.` }));
    const opened = mergeTranscript(head, [{ k: "intro", who: "you", text: sky }]);
    const anchor = transcriptAnchorId(opened, "intro");
    expect(anchor).toBeTruthy();
    const more = Array.from({ length: 50 }, (_, i) => ({ k: "intro", who: "you" as const, text: `Later claim ${i} about federal programs and why they mattered.` }));
    const trimmed = mergeTranscript(opened, more);
    expect(trimmed.length).toBe(80);
    expect(trimmed.length).toBeLessThan(opened.length + more.length);
    expect(trimmed.find((line) => line.text === sky)?.id).toBe(anchor);
    const entries = entriesFromTranscript(trimmed);
    expect(entries.some((entry) => entry.id === anchor)).toBe(true);
    const shown = settleLogicCards(entries, [{ sectionKey: "intro", text: strong, anchorId: anchor }]);
    const again = settleLogicCards(parseChatLog(serializeChatLog(shown)), [{ sectionKey: "intro", text: strong, anchorId: anchor }]);
    expect(shown.findIndex((entry) => entry.text.includes(LOGIC_STRONG_HEADLINE))).toBe(shown.findIndex((entry) => entry.id === anchor) + 1);
    expect(again.findIndex((entry) => entry.text.includes(LOGIC_STRONG_HEADLINE))).toBe(again.findIndex((entry) => entry.id === anchor) + 1);
  });
});

describe("orphaned aside reload", () => {
  it("keeps the off-task aside and Back to your introduction after reload", () => {
    const aside = "This doesn't yet speak to what the assignment asks.";
    const back = "Back to your introduction. Your call is below.";
    const strong = logicCardText({ tier: "strong", reason: "The sky is green doesn't prove the New Deal expanded federal power." })!;
    const transcript = [
      { who: "you", text: "The sky is green and that proves the New Deal expanded federal power.", k: "intro" },
      { who: "pau", text: strong, k: "intro" },
      { who: "you", text: "The Denver Broncos won the Super Bowl in 2016.", k: "intro" },
      { who: "pau", text: aside, k: "intro" },
      { who: "pau", text: back, k: "intro" },
    ];
    const saved = persistedCoachingLog({
      transcript,
      asideParas: [aside],
      asideSectionKey: "intro",
      cards: [{ sectionKey: "intro", text: strong }],
    });
    const again = persistedCoachingLog({
      earlier: parseChatLog(serializeChatLog(saved)),
      transcript,
      asideParas: [aside],
      asideSectionKey: "intro",
      cards: [{ sectionKey: "intro", text: strong }],
    });
    expect(again.filter((entry) => entry.text === aside)).toHaveLength(1);
    expect(again.filter((entry) => entry.text === back)).toHaveLength(1);
    expect(again.findIndex((entry) => entry.text === aside)).toBeLessThan(again.findIndex((entry) => entry.text === back));
    expect(again.some((entry) => entry.text.includes(LOGIC_STRONG_HEADLINE))).toBe(true);
  });

  it("keeps Back to after a Broncos aside, and under the logic alert on the green-sky path", () => {
    const aside = "This doesn't yet speak to what the assignment asks.";
    const back = "Back to your introduction. Your call is below.";
    const broncos = persistedCoachingLog({
      transcript: [
        { who: "you", text: "The Denver Broncos won the Super Bowl in 2016.", k: "intro" },
        { who: "pau", text: aside, k: "intro" },
        { who: "pau", text: back, k: "intro" },
      ],
      asideParas: [aside],
      asideSectionKey: "intro",
      cards: [],
    });
    const broncosAgain = persistedCoachingLog({
      earlier: parseChatLog(serializeChatLog(broncos)),
      transcript: [
        { who: "you", text: "The Denver Broncos won the Super Bowl in 2016.", k: "intro" },
        { who: "pau", text: aside, k: "intro" },
        { who: "pau", text: back, k: "intro" },
      ],
      asideParas: [aside],
      asideSectionKey: "intro",
      cards: [],
    });
    expect(broncosAgain.filter((entry) => entry.text === back)).toHaveLength(1);
    expect(broncosAgain.findIndex((entry) => entry.text === aside)).toBeLessThan(broncosAgain.findIndex((entry) => entry.text === back));
    const reason = "The sky is green doesn't prove the New Deal expanded federal power.";
    const strong = logicCardText({ tier: "strong", reason })!;
    const green = settleLogicCards(
      [
        chatEntry("you", "The sky is green and that proves the New Deal expanded federal power.", "sky", "intro")!,
        chatEntry("pau", back, "now:intro:0", "intro")!,
        chatEntry("pau", strong, "card", "intro")!,
      ],
      [{ sectionKey: "intro", text: strong }],
    );
    expect(green.findIndex((entry) => entry.text.includes(LOGIC_STRONG_HEADLINE))).toBeLessThan(green.findIndex((entry) => entry.text === back));
    expect(readFileSync("components/stages/loop/stance-chat.tsx", "utf8")).toContain("data-back-to");
  });
});
