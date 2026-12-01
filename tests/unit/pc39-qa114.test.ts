import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { confirmedNotes } from "@/lib/coaching/locked-notes";
import { unsupportedProof } from "@/lib/coaching/logicCheck";
import { alertClaimQuote, completeClause, decisionLineFromNotes, skeletonDecisionSummary } from "@/lib/coaching/skeletonRow";
import { sectionLockTransition } from "@/lib/coach/welcome-back";
import { healStuckOutlineSession, resumeAfterStanceLock, sectionContinueTarget } from "@/lib/stages/advance";
import { nextOpenSection } from "@/lib/stages/resume-section";

const read = (path: string) => readFileSync(path, "utf8");

const GREEN = "High schools should start later because the sky is green and that proves the bell is early.";
const LOCKED = "Some people say early classes build discipline, but I think sleepy students learn less, so a later bell still helps.";
const BODY_LOCK = "My body idea is that tired students focus worse in first period, so a later bell would help them learn.";
const EARLIER_LEAD = "Teen sleep studies show students who start later get more sleep.";

describe("QA #114: north-star last lock stays off Outline", () => {
  it("does not open stage 3, keeps current stage, and marks Ready", () => {
    const sections = [{ status: "confirmed" }, { status: "confirmed" }, { status: "confirmed" }, { status: "confirmed" }];
    expect(sectionContinueTarget(sections, 3).kind).toBe("outline");
    const exit = resumeAfterStanceLock({ legacyOutline: false, target: "outline", sectionKey: "conclusion" });
    expect(exit.nextStage).toBe(2);
    expect(exit.resume).toEqual({ stage: 2, sectionKey: "conclusion", screen: "ready" });
    expect(exit.leaveToPapers).toBe(true);
    expect(exit.resume.screen).not.toBe("outline");
    const legacy = resumeAfterStanceLock({ legacyOutline: true, target: "outline", sectionKey: "conclusion" });
    expect(legacy.nextStage).toBe(3);
    expect(legacy.resume.screen).toBe("outline");
    expect(legacy.leaveToPapers).toBe(false);
    const loop = read("components/stages/loop/coaching-loop.tsx");
    const body = loop.slice(loop.indexOf("async function continueAfterLogic"), loop.indexOf("function continueProductStage"));
    expect(body).toContain('router.push("/app")');
    expect(body.indexOf("await persistField")).toBeLessThan(body.indexOf('router.push("/app")'));
    expect(body.indexOf('router.push("/app")')).toBeLessThan(body.indexOf("requestHiddenDraftMilestone"));
    expect(body).toContain("sectionLockTransition(next.title)");
    expect(body).not.toContain("Start writing");
    expect(body).not.toContain("On to revision");
    expect(body).not.toContain("/stage/3");
    const moving = sectionContinueTarget(
      [{ status: "confirmed" }, { status: "open" }, { status: "open" }],
      0,
    );
    expect(moving.kind).toBe("section");
    if (moving.kind === "section") {
      const line = sectionLockTransition("Relief and the WPA");
      expect(line).toBe("Next stop: Relief and the WPA.");
      expect(line).not.toContain("the Relief");
    }
    const last = sectionContinueTarget(
      [{ status: "confirmed" }, { status: "confirmed" }, { status: "confirmed" }],
      2,
    );
    expect(last.kind).toBe("outline");
    const lastExit = resumeAfterStanceLock({ legacyOutline: false, target: "outline", sectionKey: "end" });
    expect(lastExit.leaveToPapers).toBe(true);
    expect(lastExit.resume.screen).toBe("ready");
    expect(body.indexOf('if (target.kind === "section")')).toBeLessThan(body.indexOf('router.push("/app")'));
  });

  it("does not repair a north-star or Ready paper into Outline", () => {
    const sections = [
      { status: "confirmed", loopStep: "confirmed" },
      { status: "open", loopStep: "probe" },
    ];
    const stayed = healStuckOutlineSession({
      currentStage: 2,
      progress: [{ stage: 2, status: "complete" }],
      sections,
      resume: { stage: 2, screen: "ready" },
      stayInStance: true,
    });
    expect(stayed.healed).toBe(false);
    expect(stayed.sections[1]?.status).toBe("open");
    const ready = healStuckOutlineSession({
      currentStage: 2,
      progress: [{ stage: 2, status: "complete" }],
      sections,
      resume: { stage: 2, screen: "ready" },
    });
    expect(ready.healed).toBe(false);
  });
});

describe("QA #112: a note on a locked section jumps before any aside", () => {
  it("moves to the next open section, including a non-content move-on", () => {
    const sections = [{ status: "confirmed" }, { status: "open" }, { status: "open" }, { status: "open" }];
    expect(nextOpenSection(sections, 0)).toBe(1);
    const chat = read("components/stages/loop/stance-chat.tsx");
    const start = chat.indexOf("async function sendNow");
    const send = chat.slice(start, chat.indexOf("sendNowRef.current = sendNow", start));
    const locked = send.indexOf('kind === "locked_in"');
    const classify = send.indexOf("props.classify");
    expect(locked).toBeGreaterThan(-1);
    expect(locked).toBeLessThan(classify);
    expect(send.slice(locked, classify)).toContain("h.jumpTo(nextOpenSection");
  });
});

describe("QA #115: the skeleton row is the locked idea", () => {
  it("uses the confirmed lock, not the longer rejected green-sky or an earlier lead", () => {
    const line = decisionLineFromNotes([GREEN, EARLIER_LEAD, LOCKED]);
    expect(line.toLowerCase()).toContain("sleepy students learn less");
    expect(line.toLowerCase()).not.toContain("sky is green");
    expect(line.toLowerCase()).not.toContain("teen sleep studies");
    expect(line).not.toMatch(/\band that$/i);
    const summary = skeletonDecisionSummary({
      leaders: [],
      style: "the assigned concept",
      verifiedSources: 0,
      idea: [GREEN, LOCKED],
    });
    expect(summary.toLowerCase()).toContain("sleepy students learn less");
    expect(summary).not.toMatch(/assigned concept/i);
    expect(summary).toMatch(/0 verified sources/);
    const body = decisionLineFromNotes([EARLIER_LEAD, BODY_LOCK]);
    expect(body.toLowerCase()).toContain("tired students focus worse");
    expect(body.toLowerCase()).not.toContain("teen sleep studies");
  });

  it("does not end a clipped line on and that", () => {
    const clipped = completeClause(GREEN);
    expect(clipped).not.toMatch(/\band that$/i);
    expect(clipped.split(/\s+/).length).toBeLessThanOrEqual(12);
    expect(clipped.toLowerCase()).not.toMatch(/\b(and|that|the)$/);
  });

  it("YOUR CLAIM follows the current idea, not the replaced green-sky", () => {
    expect(alertClaimQuote(GREEN, LOCKED)).toBe(LOCKED);
    expect(alertClaimQuote(GREEN, GREEN)).toBe(GREEN);
    const chat = read("components/stages/loop/stance-chat.tsx");
    expect(chat).toContain("alertClaimQuote");
  });

  it("the lock checks the sentence being locked, not a claim they already replaced", () => {
    const latest = confirmedNotes([GREEN, LOCKED]).join(" ");
    expect(unsupportedProof([GREEN, LOCKED].join(" "), "later start", "schools should start later")).toMatch(/sky is green/i);
    expect(unsupportedProof(latest, "later start", "schools should start later")).toBeNull();
    const loop = read("components/stages/loop/coaching-loop.tsx");
    const onConfirm = loop.slice(loop.indexOf("function onConfirm("), loop.indexOf("async function onLogicOpener("));
    expect(onConfirm).toContain("lockedNotes.join");
    expect(onConfirm).toContain("ideas: kept");
    const result = loop.slice(loop.indexOf("function onLogicResult("), loop.indexOf("function onLogicResult(") + 900);
    expect(result).toContain('choice === "continued"');
    expect(result).toContain("afterContinueAnyway()");
    expect(result).not.toContain("continueAfterLogic(\"continued\"");
  });
});
