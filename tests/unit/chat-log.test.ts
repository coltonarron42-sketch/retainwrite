import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChatLog } from "@/components/stages/chat-log";
import {
  applyPaste,
  chatEntry,
  confirmedStudentPaste,
  entriesFromTranscript,
  mergeChatLog,
  parseChatLog,
  serializeChatLog,
  type ChatLogEntry,
} from "@/lib/coaching/chat-log";

const PROMPT = "How did the New Deal expand federal power?";

function thread(): ChatLogEntry[] {
  return [
    chatEntry("you", "I think the New Deal expanded federal power through programs like the WPA.", "s1")!,
    chatEntry("pau", "So you said the New Deal expanded federal power through programs like the WPA. Looks good?", "p1")!,
    chatEntry("you", "looks good", "y1")!,
  ];
}

describe("conversation log", () => {
  it("keeps the student's voice turn and Pau's reply, and reloads them", () => {
    const saved = entriesFromTranscript([
      { who: "you", text: "The WPA put people to work." },
      { who: "pau", text: "Tell me more about that." },
      { who: "pick", text: "Yes, lock it in" },
    ]);
    expect(saved.map((entry) => entry.who)).toEqual(["you", "pau"]);
    const live = [chatEntry("you", "The WPA put people to work.", "dup")!, chatEntry("pau", "What did that change?", "p2")!];
    const merged = mergeChatLog(saved, live);
    expect(merged.map((entry) => entry.text)).toEqual([
      "The WPA put people to work.",
      "Tell me more about that.",
      "What did that change?",
    ]);
    const again = parseChatLog(serializeChatLog(merged));
    expect(again.map((entry) => entry.text)).toEqual(merged.map((entry) => entry.text));
  });

  it("offers a copyable, scrollable thread", () => {
    const html = renderToStaticMarkup(createElement(ChatLog, { entries: thread(), stage: 2 }));
    expect(html).toContain('data-chat-log');
    expect(html).toContain("overflow-y-auto");
    expect(html).toContain("select-text");
    expect(html).toContain("data-copy-message");
    expect(html).toContain("I think the New Deal expanded federal power through programs like the WPA.");
    expect(html).toContain("Looks good?");
  });
});

describe("paste only the student's confirmed words", () => {
  it("inserts what they said after they confirm the read-back, into the section note", () => {
    const offer = confirmedStudentPaste(thread(), 2);
    expect(offer).toEqual({
      field: "section",
      text: "I think the New Deal expanded federal power through programs like the WPA.",
    });
    expect(offer?.text).not.toMatch(/Looks good/);
  });

  it("uses the assignment field when Pau was reading the prompt back", () => {
    const entries = [
      chatEntry("you", PROMPT, "s")!,
      chatEntry("pau", `Here's the prompt I heard: ${PROMPT} Does that look right?`, "p")!,
      chatEntry("you", "yes", "y")!,
    ];
    expect(confirmedStudentPaste(entries, 1)?.field).toBe("assignment");
    expect(confirmedStudentPaste(entries, 1)?.text).toBe(PROMPT);
  });

  it("does not offer Pau's own sentence, a bare yes, or an unconfirmed note", () => {
    expect(confirmedStudentPaste([chatEntry("pau", "The New Deal expanded federal power. Looks good?", "p")!, chatEntry("you", "yes", "y")!], 2)).toBeNull();
    expect(confirmedStudentPaste([chatEntry("you", "The WPA grew federal power.", "s")!, chatEntry("pau", "Tell me more.", "p")!], 2)).toBeNull();
    const landed = applyPaste("Existing note", "The WPA grew federal power.");
    expect(landed).toBe("Existing note The WPA grew federal power.");
    expect(applyPaste(landed, "The WPA grew federal power.")).toBe(landed);
  });
});
