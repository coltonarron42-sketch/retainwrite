/**
 * An unsure reply ("not sure") is a teach-then-ask. Pau offers options about
 * the section and asks for the student's own idea. She never invents their
 * note or hands them a finished claim.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dropInventedClaims, guardOwnedReply, inventedForStudent } from "@/lib/coach/answer";
import { formatNoteReadBack as noteReadBack, stepAfterProbe as afterProbe } from "@/lib/chat/loop-steps";
import { OFF_TOPIC_ASIDE } from "@/lib/coaching/logicCheck";
import { keptIdeas } from "@/lib/coaching/thin";
import { directionAsk, intentReply, jobTeachAsk, pickedTeachOption, unsureReply, unsureStoredLesson, unsureTeachAsk } from "@/lib/stages/stance-intent";
import { idkFollowUp } from "@/lib/coaching/leadOffer";
import { RECAP_ASK, recapDeeperLines, recapTeachFor, sectionRecapLines } from "@/lib/coaching/sectionRecap";
import { stanceTurnParas, VAGUE_CONFIRM } from "@/components/stages/loop/stance-chat";

const read = (p: string) => readFileSync(p, "utf8");

describe("unsure reply", () => {
  it("matches a bare unsure reply and leaves a real claim alone", () => {
    for (const said of ["not sure", "Not sure.", "I'm not sure", "I am not sure", "idk", "I don't know", "I do not know", "whatever", "no idea", "I have no idea", "not sure what to write"]) {
      expect(unsureReply(said)).toBe(true);
    }
    expect(unsureReply("The New Deal created Social Security and that changed who the federal government helped.")).toBe(false);
    expect(unsureReply("not sure the WPA reached every town")).toBe(false);
  });

  it("teaches with options, then asks for their idea", () => {
    const lines = unsureTeachAsk("Setting the Stage");
    const text = lines.join(" ");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/\?$/);
    expect(lines[0]).toMatch(/program, a change, or a result/);
    expect(lines[0]).toMatch(/Setting the Stage/);
    expect(lines[1]).toMatch(/your own words/i);
    expect(text).not.toMatch(/you've already|want to lock|stage 2|i think|my note|my claim/i);
    expect(text).not.toMatch(/The New Deal|Social Security|the sky is green/);
  });

  it("is never kept as the student's note", () => {
    expect(keptIdeas(["not sure", "idk"])).toEqual([]);
  });

  it("coachAnswer and intentReply never keep an invented note or a finished claim", () => {
    const madeUp =
      "Stage 2, Setting the Stage section. This part sets up the crash and FDR's first moves. You've already noted relief moved slow at first but WPA got millions working quick. Want to lock the idea that the New Deal turned a national emergency into permanent federal reach, using the WPA as the first clear example? What's the one sentence you want to open with?";
    expect(inventedForStudent("You've already noted relief moved slow at first but WPA got millions working quick.")).toBe(true);
    expect(inventedForStudent("Want to lock the idea that the New Deal turned a national emergency into permanent federal reach, using the WPA as the first clear example?")).toBe(true);
    expect(inventedForStudent("The New Deal turned a national emergency into permanent federal reach using the WPA.")).toBe(true);
    expect(inventedForStudent("This part sets up the crash and FDR's first moves.")).toBe(false);
    expect(inventedForStudent("What's the one sentence you want to open with?")).toBe(false);
    const kept = dropInventedClaims(madeUp);
    expect(kept).not.toMatch(/you've already|want to lock|stage 2|turned a national/i);
    expect(kept).toMatch(/This part sets up/);
    expect(kept).toMatch(/What's the one sentence/);
    const fallback = unsureTeachAsk("Setting the Stage");
    expect(guardOwnedReply(["You've already noted relief moved slow and the WPA got millions working."], fallback)).toEqual(fallback);
    expect(guardOwnedReply(["The New Deal created permanent federal programs through the WPA and Social Security."], fallback)).toEqual(fallback);
    const help = intentReply("request_help", { turn: "probe", section: { title: "Setting the Stage" } }).join(" ");
    expect(help).toMatch(/\?/);
    expect(help).not.toMatch(/you've already|want to lock|stage 2|the idea that/i);
    const loop = read("components/stages/loop/coaching-loop.tsx");
    const answer = loop.slice(loop.indexOf("async function coachAnswer"), loop.indexOf("async function fetchFit"));
    expect(answer).toContain("dropInventedClaims");
    expect(answer).toContain("unsureTeachAsk(sectionTitle)");
  });

  it("is answered before any model call, with the scripted teach-then-ask", () => {
    const chat = read("components/stages/loop/stance-chat.tsx");
    const send = chat.slice(chat.indexOf("const noteRoute = studentNoteRoute"));
    expect(send.indexOf("unsureReply(text)")).toBeGreaterThan(-1);
    expect(send.indexOf("unsureReply(text)")).toBeLessThan(send.indexOf("props.classify(text, ask)"));
    expect(send).toContain('"unsure"');
    const loop = read("components/stages/loop/coaching-loop.tsx");
    const aside = loop.slice(loop.indexOf("async function onAside"), loop.indexOf("function onDiscuss"));
    expect(aside).toContain('forced === "direction"');
    expect(aside).toContain("unsureReply(said)");
    expect(aside).toContain("unsureTeachAsk(section.title)");
    expect(aside).toContain('forced === "direction" || unsure ? null');
  });
});

describe("after the teach, the next note is read back before lock", () => {
  const note = "Social Security still exists today and that shows a lasting federal program.";

  it("echoes the note in the confirm read-back, not under the teach", () => {
    const back = noteReadBack(note);
    expect(back).toContain(note);
    expect(back).toMatch(/Are you comfortable moving forward with this\?$/);
    expect(back).not.toMatch(/A claim in|Which of those/);
    const paras = stanceTurnParas("confirm", {
      section: {
        key: "stage",
        title: "Setting the Stage",
        needs: "",
        mode: "lesson",
        status: "open",
        concept: null,
        teachAspect: null,
        chosenLead: null,
        ideas: [note],
        logic: null,
      },
      card: null,
      mirrorAsk: "",
      activeTrigger: null,
    });
    expect(paras.join(" ")).toContain(note);
    expect(paras.join(" ")).not.toMatch(/A claim in/);
    const chat = read("components/stages/loop/stance-chat.tsx");
    const send = chat.slice(chat.indexOf("async function sendNow"));
    const probe = send.slice(send.indexOf('case "probe"'), send.indexOf('case "name_lead"'));
    expect(probe).toContain("noteReadBack(text)");
    expect(probe).toContain("you(text), pau(noteReadBack(text))");
    expect(chat).toContain("Lock sits under the read-back");
  });
});

describe("three body idks never lock an empty note", () => {
  it("teaches, offers leads once, then teaches the job, and never offers a lock", () => {
    expect(idkFollowUp({ kind: "body", offerShown: false, warmed: false })).toBe("unsure");
    expect(idkFollowUp({ kind: "body", offerShown: false, warmed: true })).toBe("offer");
    expect(idkFollowUp({ kind: "body", offerShown: true, warmed: true })).toBe("job");
    const empty = { ideas: [] as string[], searchStatus: "not_needed" as const };
    const saved = afterProbe(empty, "idk", false);
    expect(saved).toEqual({ ideas: [], loopStep: "probe" });
    expect(afterProbe(empty, "idk", false).loopStep).toBe("probe");
    expect(afterProbe({ ...empty, ideas: saved.ideas }, "idk", false)).toEqual({ ideas: [], loopStep: "probe" });
    expect(keptIdeas(["idk", "idk", "idk"])).toEqual([]);
    const job = jobTeachAsk("Relief and the WPA", "Show one program the New Deal used.");
    expect(job.join(" ")).not.toMatch(/outline|lock it in|sharpen/i);
    expect(job.at(-1)).toMatch(/\?$/);
    const chat = read("components/stages/loop/stance-chat.tsx");
    expect(chat).toContain('kind === "confirm" && keptIdeas(section.ideas ?? []).length');
    expect(chat).not.toContain("sharpen it in your outline");
    const send = chat.slice(chat.indexOf("async function sendNow"));
    const offerAt = send.indexOf('section.leadOffer === "open"');
    const unsureAt = send.indexOf("unsureReply(text)");
    expect(unsureAt).toBeGreaterThan(-1);
    expect(unsureAt).toBeLessThan(offerAt);
    expect(send).toContain('if (section.leadOffer === "open")');
    expect(send).toContain('"job"');
    const paras = stanceTurnParas("confirm", {
      section: {
        key: "body",
        title: "Relief and the WPA",
        needs: "Show one program the New Deal used.",
        ideas: ["idk"],
        concept: "the assigned concept",
        mode: "lesson",
        logic: null,
      } as never,
      card: null,
      mirrorAsk: "",
      activeTrigger: null,
      lastNote: "idk",
    });
    expect(paras.join(" ")).not.toMatch(/want to go with it/i);
    expect(paras.join(" ")).not.toContain(VAGUE_CONFIRM);
    const loop = read("components/stages/loop/coaching-loop.tsx");
    const confirm = loop.slice(loop.indexOf("function onConfirm"), loop.indexOf("function onConfirm") + 500);
    expect(confirm).toContain("if (!kept.length) return;");
  });

  it("a job teach or the generic unsure lesson sets no recap", () => {
    const jobOnly = {
      concept: "the assigned concept",
      title: "Relief and the WPA",
      job: "Show one program the New Deal used.",
    };
    expect(recapTeachFor(jobOnly)).toBeNull();
    expect(recapTeachFor({ ...jobOnly, taught: unsureStoredLesson("Relief and the WPA") })).toBeNull();
    expect(recapTeachFor({
      ...jobOnly,
      taught: {
        concept: "Show one program the New Deal used",
        parts: ["Show one program the New Deal used"],
        definition: "Show one program the New Deal used is what this section has to make clear.",
      },
    })).toBeNull();
    const otherJob = recapTeachFor({
      concept: "the assigned concept",
      title: "Conclusion",
      job: "Pull the argument together and say why it matters.",
      taught: {
        concept: "Pull the argument together and say why it matters",
        parts: ["Pull the argument together and say why it matters"],
        definition: "Pull the argument together and say why it matters is what this section has to make clear.",
      },
    });
    expect(otherJob).toBeNull();
    const loop = read("components/stages/loop/coaching-loop.tsx");
    const aside = loop.slice(loop.indexOf("async function onAside"), loop.indexOf("function onDiscuss"));
    expect(aside).not.toContain("jobStoredLesson");
    expect(aside).not.toContain("taught:");
    expect(loop).not.toContain("unsureStoredLesson(section.title)");
    expect(loop).not.toContain("jobStoredLesson");
  });

  it("a real teach card recaps distinct parts, and I'm ready on the last section opens My Papers", () => {
    const body = recapTeachFor({
      concept: "the assigned concept",
      title: "Relief and the WPA",
      job: "Show one program the New Deal used.",
      decision: { pick: "servant leadership", answer: "" },
    });
    const close = recapTeachFor({
      concept: "transformational leadership",
      title: "Conclusion",
      job: "Pull the argument together and say why it matters.",
    });
    expect(body).not.toBeNull();
    expect(close).not.toBeNull();
    expect(body!.parts.length).toBeGreaterThan(1);
    expect(new Set(body!.parts.map((part) => part.toLowerCase())).size).toBe(body!.parts.length);
    for (const part of body!.parts) expect(part.toLowerCase()).not.toBe(body!.concept.toLowerCase());
    const bodyLines = sectionRecapLines(body!);
    const closeLines = sectionRecapLines(close!);
    expect(bodyLines[0]).toContain("Listening before deciding");
    expect(bodyLines[0]).not.toContain("Show one program the New Deal used covers");
    expect(bodyLines[0]).not.toBe(closeLines[0]);
    expect(bodyLines.at(-1)).toBe(RECAP_ASK);
    expect(closeLines.at(-1)).toBe(RECAP_ASK);
    expect(bodyLines.join(" ") + closeLines.join(" ")).not.toMatch(/\bA claim\b/);
    const deeper = recapDeeperLines(body!);
    expect(deeper.join(" ")).toMatch(/how servant leadership works/i);
    expect(deeper.join(" ")).not.toMatch(/how A claim works|how Show one program/i);
    expect(deeper.at(-1)).toBe("Which part of servant leadership fits what this section has to do?");
    const titled = sectionRecapLines({
      concept: "The New Deal",
      job: "",
      parts: ["public works", "relief checks"],
      definition: "The New Deal is a set of federal programs.",
      why: null,
      general: false,
    });
    expect(titled[0]).toMatch(/^The New Deal covers /);
    expect(titled[1]).toBe("The New Deal is a set of federal programs.");
    const claim = recapDeeperLines({
      concept: "A claim",
      job: "Show one program.",
      parts: ["public works", "relief checks"],
      definition: "A claim names a program, a change, or a result.",
      why: null,
      general: false,
    });
    expect(claim.at(-1)).toBe("Which part of a claim fits what this section has to do?");
    const chat = read("components/stages/loop/stance-chat.tsx");
    expect(chat).toContain('data-recap-deeper');
    expect(chat).toContain('data-recap-ready');
    expect(chat).toContain("Go deeper");
    expect(chat).toContain("I'm ready");
    expect(chat).toContain('h.recapChoice?.("next", [])');
    const loop = read("components/stages/loop/coaching-loop.tsx");
    const choice = loop.slice(loop.indexOf("function onRecapChoice"), loop.indexOf("async function onNamedSections"));
    expect(choice).toContain('screen: "ready"');
    expect(choice).not.toContain('router.push("/app")');
    expect(choice).toContain("enterDraftingInChat()");
  });
});

describe("an offered option is a direction, not off-task", () => {
  it("asks for their own words and does not use the off-task aside", () => {
    expect(pickedTeachOption("a program")).toBe("a program");
    expect(pickedTeachOption("A change.")).toBe("a change");
    expect(pickedTeachOption("The WPA was a program that put people to work.")).toBeNull();
    const ask = directionAsk("a program");
    expect(ask).toMatch(/A program is a direction/);
    expect(ask).toMatch(/your own words/i);
    expect(ask).not.toBe(OFF_TOPIC_ASIDE);
    const chat = read("components/stages/loop/stance-chat.tsx");
    const send = chat.slice(chat.indexOf("const noteRoute = studentNoteRoute"));
    expect(send.indexOf("pickedTeachOption(text)")).toBeLessThan(send.indexOf('onAside("content", turn, [pau(ask), you(text)], "off_task")'));
  });
});
