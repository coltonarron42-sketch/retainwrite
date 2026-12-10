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

  it("shows the dictation mic when dictationWithRealtime is on even if legacy voice is off", () => {
    expect(composer).toContain("const dictationMic = speechRec && (legacyVoiceOn() || dictationWithRealtime)");
    expect(composer).toContain("dictationMic && !callOn");
  });

  it("keeps dictation off when legacy voice is off and dictationWithRealtime is false (default)", () => {
    expect(composer).toContain("dictationWithRealtime = false");
    expect(composer).toMatch(/dictationMic = speechRec && \(legacyVoiceOn\(\) \|\| dictationWithRealtime\)/);
    expect(draftingStage).not.toContain("dictationWithRealtime");
    expect(draftingMainChat).toContain("dictationWithRealtime={Boolean(rtMode)}");
  });

  it("does not enable the legacy voice-call composer path from dictationWithRealtime alone", () => {
    expect(composer).toContain("const callOn = voice && legacyCanDictate && !realtimeSlot");
    expect(composer).toContain("const legacyCanDictate = legacyVoiceOn() && speechRec");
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