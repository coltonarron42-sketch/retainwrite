import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const draftingMainChat = readFileSync("components/stages/chat/drafting-main-chat.tsx", "utf8");
const draftingStage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
const composer = readFileSync("components/stages/stage1/chat-composer.tsx", "utf8");
const skeletonEdit = readFileSync("components/skeleton/skeleton-hand-edit.tsx", "utf8");

describe("main chat voice (decisions 18–19)", () => {
  it("offers dictation and a separate spoken-conversation control", () => {
    expect(draftingMainChat).toContain("dictationWithRealtime");
    expect(draftingMainChat).toContain("MainChatVoiceWaveButton");
    expect(draftingMainChat).toContain("VoiceCallOverlay");
    expect(draftingMainChat).toContain("data-voice-conversation");
  });

  it("dictation only changes the composer value, never auto-sends", () => {
    expect(composer).toContain("dictationWithRealtime");
    const mic = composer.slice(composer.indexOf("function toggleMic"), composer.indexOf("function pick"));
    expect(mic).toContain("onChange(");
    expect(mic).not.toContain("onSend(");
    expect(mic).not.toMatch(/\bsend\(\)/);
  });

  it("archives the realtime transcript when the call ends", () => {
    expect(draftingStage).toContain("voiceThreadAfterCall");
    expect(draftingStage).toContain("archiveVoiceCall");
    expect(draftingStage).toContain("stage: 3");
  });

  it("Skeleton hand-edit has no mic or voice wave", () => {
    expect(skeletonEdit).not.toMatch(/data-main-chat-voice-call|AudioLines|toggleMic|data-rt-call/);
  });
});