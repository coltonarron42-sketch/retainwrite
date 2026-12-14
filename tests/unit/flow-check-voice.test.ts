import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  archiveFlowCheckVoiceCall,
  flowCheckRecommendationText,
  flowCheckVoiceBoot,
  flowCheckVoiceScreenText,
  FLOW_CHECK_FIRST_TURN_HINT,
} from "@/lib/voice/flow-check-voice";

const draftingMainChat = readFileSync("components/stages/chat/drafting-main-chat.tsx", "utf8");
const client = readFileSync("lib/voice/realtime/client.ts", "utf8");
const relay = readFileSync("lib/voice/realtime/relay.ts", "utf8");
const persona = readFileSync("lib/voice/realtime/persona.ts", "utf8");

const sampleFlag = {
  id: "f1",
  sectionTitle: "Introduction",
  reason: "It's long, and 'is' doesn't match a plural subject. Do you want to change it?",
  suggestion: null,
  structureNote: null,
  leadIn: null,
  currentSentence:
    "Mission statements and vision statements and values is important for every company because it tells people what the company stands for.",
};

describe("flow-check voice (decision 20)", () => {
  it("builds call context from the recommendation and flagged sentence", () => {
    const reco = flowCheckRecommendationText(sampleFlag);
    const screen = flowCheckVoiceScreenText(sampleFlag);
    expect(reco).toContain("doesn't match a plural subject");
    expect(screen).toContain("Flow check · Introduction");
    expect(screen).toContain(sampleFlag.currentSentence);
    expect(screen).toContain(`Recommendation: ${reco}`);
    expect(screen).toMatch(/Coaching only/i);
  });

  it("dedupes student speech that matches the revision box on End", () => {
    const live = [
      { who: "pau" as const, text: sampleFlag.reason },
      { who: "you" as const, text: "Yes, I want to change it." },
    ];
    const revision = "Yes, I want to change it.";
    const thread = archiveFlowCheckVoiceCall("p", "f1", live, revision);
    expect(thread.some((line) => line.who === "you")).toBe(false);
    expect(thread).toHaveLength(1);
  });

  it("draft /draft wiring unchanged (reference for PR trace)", () => {
    expect(draftingMainChat).toContain("VoiceCallOverlay");
    expect(draftingMainChat).toContain("MainChatVoiceWaveButton");
  });

  it("boot payload includes recommendation and sentence for connect", () => {
    const boot = flowCheckVoiceBoot(sampleFlag);
    expect(boot.screen).toContain(sampleFlag.currentSentence);
    expect(boot.screen).toContain("Recommendation:");
    expect(boot.spoken).toContain("plural subject");
    expect(boot.screen).not.toMatch(/conclusion time/i);
  });

  it("sends rw.screen before rw.start with flowCheck=1 (not stage-2 drafting boot)", () => {
    expect(client).toContain('q.set("flowCheck", "1")');
    expect(client).toContain("bootScreen");
    const open = client.slice(client.indexOf("ws.onopen"), client.indexOf("ws.onmessage"));
    expect(open.indexOf("this.screenMsg")).toBeLessThan(open.indexOf("rw.start"));
    expect(persona).toContain("buildFlowCheckInstructions");
    expect(persona).not.toMatch(/buildFlowCheckInstructions[\s\S]*Stage 2\. Roadmap/);
    expect(relay).toContain("FLOW_CHECK_FIRST_TURN_HINT");
    expect(relay).toMatch(/flowCheck[\s\S]*buildFlowCheckInstructions/);
    expect(FLOW_CHECK_FIRST_TURN_HINT).toMatch(/recommendation/i);
  });
});