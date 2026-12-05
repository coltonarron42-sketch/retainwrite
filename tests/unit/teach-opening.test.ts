import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { keptIdeas } from "@/lib/coaching/thin";
import {
  conceptTeachCard,
  nextSectionOpening,
  openingForSection,
  teachRequest,
} from "@/lib/coaching/teach";
import { jobTeachAsk } from "@/lib/stages/stance-intent";

describe("a section opens on its concept teach card", () => {
  it("opens Servant Leadership on the teach card and leaves a history section on the probe", () => {
    const servant = openingForSection({ title: "Servant Leadership", job: "Show how the style works.", mode: "lesson" });
    expect(servant.loopStep).toBe("teach");
    expect(servant.concept).toBe("servant leadership");
    const card = conceptTeachCard({ decision: { pick: servant.concept ?? "", answer: "" } }, "lesson_concept");
    expect(card?.concept).toBe("servant leadership");
    expect(card?.definition.length).toBeGreaterThan(20);
    expect(card?.ask).toMatch(/\?$/);
    const history = openingForSection({
      title: "The Causes of the Great Depression",
      job: "Explain what happened and why it mattered.",
      mode: "lesson",
    });
    expect(history.loopStep).toBe("probe");
    expect(history.concept).toBeNull();
    const fromPick = openingForSection({
      pick: "Transformational",
      title: "Body",
      job: "Develop one piece of the argument.",
      mode: "lesson",
    });
    expect(fromPick.loopStep).toBe("teach");
    expect(fromPick.concept).toBe("transformational leadership");
    const fromTopic = openingForSection({
      topic: "I want to write about servant leadership in a team.",
      title: "Body paragraph",
      job: "One example.",
      mode: "lesson",
    });
    expect(fromTopic.concept).toBe("servant leadership");
    expect(fromTopic.loopStep).toBe("teach");
  });

  it("keeps the teach opening after reload and does not send a started section back", () => {
    const saved = nextSectionOpening(
      {
        title: "Servant Leadership",
        needs: "Show how the style works.",
        mode: "lesson",
        loopStep: "teach",
        concept: "servant leadership",
        ideas: [],
        status: "open",
        teachStatus: null,
      },
      {},
    );
    expect(saved).toEqual({ concept: "servant leadership", loopStep: "teach" });
    const started = nextSectionOpening(
      {
        title: "Servant Leadership",
        needs: "Show how the style works.",
        mode: "lesson",
        loopStep: "probe",
        concept: "servant leadership",
        ideas: ["The leader listened before deciding."],
        status: "open",
        teachStatus: "explored",
      },
      { pick: "servant leadership" },
    );
    expect(started.loopStep).toBe("probe");
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    expect(loop).toContain("openingForSection");
    expect(loop).toContain("nextSectionOpening");
    expect(loop).toContain('loopStep: opening.loopStep');
    expect(loop).toContain("conceptTeachCard({ decision: { pick: section.concept");
  });
});

describe("a request to be taught is not a note", () => {
  it("opens the teach card for a known concept and the job teach otherwise", () => {
    const note = "What's important is that leaders serve first";
    expect(teachRequest(note)).toBeNull();
    expect(keptIdeas([note])).toEqual([note]);
    expect(teachRequest("What is servant leadership?")).toEqual({ concept: "servant leadership" });
    expect(teachRequest("Can you teach me the concept?")).toEqual({ concept: null });
    const known = teachRequest("What is servant leadership? Can you teach me the concept?");
    expect(known).toEqual({ concept: "servant leadership" });
    expect(teachRequest("teach me")).toEqual({ concept: null });
    expect(teachRequest("what is the Dust Bowl?")).toEqual({ concept: null });
    expect(teachRequest("explain the New Deal")).toBeNull();
    expect(teachRequest("explain the New Deal to me")).toEqual({ concept: null });
    const job = jobTeachAsk("The Causes of the Great Depression", "Explain what happened and why it mattered.");
    expect(job.at(-1)).toMatch(/your own words/i);
    expect(teachRequest("The New Deal expanded federal power through programs like the WPA and Social Security.")).toBeNull();
    const chat = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
    const send = chat.slice(chat.indexOf("async function sendNow"));
    expect(send.indexOf("teachRequest(text)")).toBeGreaterThan(-1);
    expect(send.indexOf("teachRequest(text)")).toBeLessThan(send.indexOf("h.probeSave"));
    expect(send).toContain("h.teachAsk?.([you(text)], asked.concept)");
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    const ask = loop.slice(loop.indexOf("function onTeachAsk"), loop.indexOf("function onTeachAspect"));
    expect(ask).toContain('loopStep: "teach"');
    expect(ask).toContain('onAside("request_help", "probe", more, "job")');
    expect(ask).not.toContain("ideas:");
  });
});
