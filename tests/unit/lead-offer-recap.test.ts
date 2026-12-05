import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chatEntry, persistedCoachingLog, parseChatLog, serializeChatLog, logicCardText, settleLogicCards } from "@/lib/coaching/chat-log";
import { LEAD_OFFER, confusionSign, explicitLeadAsk, leadOfferReply, leadTrigger } from "@/lib/coaching/leadOffer";
import { RECAP_ASK, recapChoice, recapDeeperLines, sectionRecapLines } from "@/lib/coaching/sectionRecap";
import { LOGIC_STRONG_HEADLINE } from "@/lib/coaching/logicCheck";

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
    expect(chat).toContain("Keep my angle");
  });

  it("reads a yes as accept and a no or a real idea as leaving the offer", () => {
    expect(leadOfferReply("Yes")).toBe("accept");
    expect(leadOfferReply("no thanks")).toBe("decline");
    expect(leadOfferReply("The WPA put people to work on roads and schools.")).toBe("idea");
  });
});

describe("section recap placement", () => {
  it("is three short lines, generic, and asks before the next section", () => {
    const lines = sectionRecapLines({ concept: "Federal power", parts: ["programs", "reach"] });
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("Federal power");
    expect(lines[0]).toContain("programs");
    expect(lines[2]).toBe(RECAP_ASK);
    expect(lines.join(" ")).not.toMatch(/The WPA put millions/);
    const general = sectionRecapLines({ concept: "Federal power", parts: [] });
    expect(general[0]).toMatch(/general background/i);
  });

  it("skips to the next section, and go deeper does not start the next teach", () => {
    expect(recapChoice("ready for the next section")).toBe("next");
    expect(recapChoice("skip")).toBe("next");
    expect(recapChoice("go deeper on the concept")).toBe("deeper");
    const deeper = recapDeeperLines("Federal power");
    expect(deeper.join(" ")).not.toContain("Section 2");
    expect(deeper.at(-1)).toBe(RECAP_ASK);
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
});
