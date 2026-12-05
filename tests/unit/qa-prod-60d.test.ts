import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { afterContinueAnyway, probeSubmitTransition, withoutAlertReadBack } from "@/lib/coaching/probeLogic";
import { finalizeLogicCheck, logicCheckFromNotes, LOGIC_STRONG_DETAIL, LOGIC_STRONG_HEADLINE } from "@/lib/coaching/logicCheck";
import { exampleLeadBatch } from "@/lib/coaching/exampleLeads";
import { recapTeachFor, sectionRecapLines } from "@/lib/coaching/sectionRecap";
import { studentNoteRoute } from "@/lib/coaching/thin";
import { teachRequest } from "@/lib/coaching/teach";
import { paperListStatus } from "@/lib/papers/status";
import { resumeAfterStanceLock, sectionContinueTarget } from "@/lib/stages/advance";
import { resumeCoachingIndex } from "@/lib/stages/resume-section";
import { stanceTurnFor } from "@/lib/stages/stance-turn";

const SHEET = "History 201. Explain how the New Deal expanded federal power.";
const SKY = "The sky is green and that proves the New Deal expanded federal power.";
const LEADERS = "What's important is that leaders serve first.";
const PROMPT = "How does servant leadership show up when a leader puts the team first?";

function check(notes: string, extra?: { readings?: string; sectionTitle?: string; mode?: "lesson" | "memory" }) {
  const raw = logicCheckFromNotes({
    notes,
    assignmentText: SHEET,
    rubricRef: "lesson_concept",
    mode: extra?.mode ?? "lesson",
    confirmedPrompt: "How did the New Deal expand federal power?",
    confirmedTopic: "the New Deal",
    readings: extra?.readings,
    sectionTitle: extra?.sectionTitle,
  });
  return finalizeLogicCheck(raw, {
    assignmentText: SHEET,
    studentNotes: notes,
    mode: extra?.mode ?? "lesson",
    rubricRequiresCounterargument: false,
    validRubricRefs: ["lesson_concept", "prompt", "ethics"],
  });
}

describe("QA prod 60d3249", () => {
  it("a false proof stays a strong logic check even when a reading shares its words", () => {
    expect(teachRequest(SKY)).toBeNull();
    const result = check(SKY, {
      readings: "A green sky over the New Deal programs. Federal power grew.",
      sectionTitle: "The New Deal",
    });
    expect(result.result.tier).toBe("strong");
    expect(result.result.basis).toBe("defies_logic");
    expect(LOGIC_STRONG_HEADLINE).toBe("Hold up. This needs a fix before you move on.");
    expect(LOGIC_STRONG_DETAIL).toBe("This claim doesn't hold up as written.");
    const step = probeSubmitTransition({ ideas: [], searchStatus: "not_needed" }, SKY, false, result);
    expect(step.loopStep).toBe("logic_check");
    expect(step.showWarning).toBe(true);
    const saved = withoutAlertReadBack(
      [
        { who: "you", text: SKY },
        { who: "pau", text: `Your note: ${SKY} Are you comfortable moving forward with this?` },
      ],
      true,
    );
    expect(saved.map((line) => line.text).join(" ")).not.toMatch(/comfortable moving forward/);
  });

  it("after Continue anyway a new claim still gets a logic check", () => {
    const stayed = afterContinueAnyway();
    expect(stayed.loopStep).toBe("confirm");
    expect(stayed.continued).toBe(true);
    const next = "The New Deal worked because everyone got a job.";
    const logic = check(next);
    expect(logic.result.tier).not.toBe("pass");
    const step = probeSubmitTransition({ ideas: [SKY], searchStatus: "not_needed" }, next, false, logic);
    expect(step.loopStep).toBe("logic_check");
    expect(step.showWarning).toBe(true);
    const chat = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
    const sendAt = chat.indexOf("async function sendNow");
    const send = chat.slice(sendAt, chat.indexOf("A false proof is not a request", sendAt) + 80);
    expect(send).toContain("looksLikeLogicClaim(text)");
    const probe = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    const save = probe.slice(probe.indexOf("async function onProbeSave"), probe.indexOf("function rememberShownLeads"));
    expect(save).toContain("logic.result.tier === \"strong\"");
    expect(save).toContain("withoutAlertReadBack");
  });

  it("yes with no stored pages stays on the idea turn, and a typed idea is a note", () => {
    const empty = exampleLeadBatch({
      concept: "servant leadership",
      assignmentText: "Explain servant leadership.",
      studentIdea: "",
      rubricRef: "lesson_concept",
      section: { key: "body", title: "Body" },
      materials: [],
    });
    expect(empty.candidates).toEqual([]);
    expect(
      stanceTurnFor(
        { mode: "lesson", loopStep: "search", status: "open", hasLogic: false, logicRevealed: false },
        { hasCard: false, personalized: true, hasBatch: false },
      ),
    ).toBe("probe");
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    const accept = loop.slice(loop.indexOf("function onAcceptLeads"), loop.indexOf("function onDeclineLeads"));
    expect(accept).toContain("storedLeadCandidates");
    expect(accept.indexOf("if (!storedLeadCandidates(section).length)")).toBeLessThan(accept.indexOf('loopStep: "search"'));
    const name = loop.slice(loop.indexOf("function onNameLead"), loop.indexOf("function onPickLead"));
    expect(name).toContain("onProbeSave");
    expect(name).not.toContain("cardFromLeadResearch");
    const chat = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
    const typedAt = chat.indexOf("Typed words are the student's note");
    const typed = chat.slice(typedAt, typedAt + 280);
    expect(typed).toContain("probeSave");
    expect(typed).not.toContain("nameLead");
    const batchAt = chat.indexOf("props.batch.ranked.length > 0 || props.batch.wildcard");
    expect(batchAt).toBeGreaterThan(chat.indexOf("LeadBatchView"));
  });

  it("leaders serve first is a content note, and a sports fact stays off-task", () => {
    expect(studentNoteRoute(LEADERS, PROMPT, PROMPT)).not.toBe("off_task");
    expect(studentNoteRoute("The Denver Broncos won the Super Bowl in 2016.", PROMPT, PROMPT)).toBe("off_task");
    expect(teachRequest(LEADERS)).toBeNull();
  });

  it("recap line 1 is sentence-case, line 2 is the concept card, and chips survive a reload", () => {
    const card = recapTeachFor({
      concept: "servant leadership",
      title: "Body",
      job: "This part develops one piece of the argument.",
      assignment: "Write the whole assignment prompt here. It must not become line 2 of the recap.",
    })!;
    const lines = sectionRecapLines(card);
    expect(lines[0]).toMatch(/^Servant leadership covers /);
    expect(lines[1]).toBe("A way of leading that puts other people's growth and needs ahead of the leader's status.");
    expect(lines[1]).not.toContain("whole assignment prompt");
    expect(
      stanceTurnFor(
        { mode: "lesson", loopStep: "confirmed", status: "confirmed", hasLogic: false, logicRevealed: false, recap: "ask" },
        { hasCard: false, personalized: false, hasBatch: false },
      ),
    ).toBe("recap");
    expect(
      resumeCoachingIndex(
        [
          { status: "confirmed", recap: "ask" },
          { status: "open" },
        ],
        0,
      ),
    ).toBe(0);
    const chat = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
    expect(chat).toContain("data-recap-deeper");
    expect(chat).toContain("data-recap-ready");
  });

  it("the last lock of a skipped outline opens My Papers Ready, not Research", () => {
    const target = sectionContinueTarget(
      [
        { status: "confirmed" },
        { status: "skipped" },
        { status: "confirmed" },
      ],
      2,
    );
    expect(target.kind).toBe("outline");
    const exit = resumeAfterStanceLock({ legacyOutline: false, target: "outline", sectionKey: "conclusion" });
    expect(exit.leaveToPapers).toBe(true);
    expect(exit.resume.screen).toBe("ready");
    expect(exit.nextStage).not.toBe(3);
    expect(paperListStatus({ current_stage: 2, resume: exit.resume })).toBe("Ready");
    expect(paperListStatus({ current_stage: 2, resume: { screen: "stance" } })).toBe("Research");
  });

  it("a teach chip writes the Quick lesson line into the log", () => {
    const chat = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
    const record = chat.slice(chat.indexOf("const teachRecord"), chat.indexOf("const pick ="));
    expect(record).toContain("quickLessonLine(card.concept, card.definition)");
    const chips = chat.slice(chat.indexOf('kind === "teach_card" && card'), chat.indexOf('kind === "probe" && props.safetyNote'));
    expect(chips).toContain("...teachRecord, pick(quality)");
    expect(chips).not.toContain("[pau(card.ask), pick(quality)]");
  });
});
