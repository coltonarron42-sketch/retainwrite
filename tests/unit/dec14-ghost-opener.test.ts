import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NEW_PAPER_OPENER_SYSTEM, newPaperOpenerContext } from "@/lib/server/coach/new-paper-opener";

const read = (p: string) => readFileSync(p, "utf8");

describe("Colton Dec 14: ghost outline internal only, no Stage 1 empty state", () => {
  it("shows no placeholder outline or empty-section hint in the Skeleton or paper home", () => {
    for (const p of [
      "components/skeleton/skeleton-workspace-panel.tsx",
      "components/skeleton/skeleton-section-editor.tsx",
      "components/papers/paper-home.tsx",
    ]) {
      const src = read(p);
      expect(src).not.toContain("will appear here");
      expect(src).not.toContain("EMPTY_SKELETON_HINT");
    }
  });

  it("opens every paper straight into the continuous chat", () => {
    const bridge = read("components/papers/paper-chat-bridge.tsx");
    expect(bridge).not.toContain("AssignmentIntake");
    expect(bridge).toContain("const showContinuousChat = !showFlowChecks;");
  });

  it("has no canned opener in the chat, and asks the server for Pau's own opener", () => {
    const chat = read("components/stages/chat/continuous-coach-chat.tsx");
    expect(chat).not.toContain("What's the first idea or section you want to work on together?");
    expect(chat).not.toContain("I've got your assignment right here.");
    expect(chat).toContain("/coach/open");
  });

  it("writes the opener with Pau's own lean role and describes an empty paper as facts", () => {
    expect(NEW_PAPER_OPENER_SYSTEM).toContain("brand-new paper");
    expect(newPaperOpenerContext({ document: null })).toContain("Nothing is known about this paper yet");
    expect(newPaperOpenerContext({ document: null, title: "New paper", assignmentPrompt: "Write about phones." })).toBe(
      "Assignment: Write about phones.",
    );
  });

  it("returns the saved opener instead of writing a second one", () => {
    const route = read("app/api/papers/[paperId]/coach/open/route.ts");
    expect(route).toContain("if (existing.length)");
    expect(route).toContain('id: OPENER_TURN_ID');
  });
});
