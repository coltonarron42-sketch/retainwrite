import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChatLog } from "@/components/stages/chat-log";
import { chatEntry, confirmedStudentPaste, isPasteReadBack, pasteOffers, stage1Log } from "@/lib/coaching/chat-log";
import { noteReadBack } from "@/lib/coaching/researchCopy";
import { plansFromStudentSections } from "@/lib/coaching/namedSections";

describe("QA #193 #194 #196 paste and section naming", () => {
  it("#193 keeps Begin coaching enabled and does not auto-advance on typed looks good", () => {
    const intake = readFileSync("components/stages/stage1/assignment-intake.tsx", "utf8");
    const confirm = readFileSync("components/stages/stage1/pau-pau-confirm.tsx", "utf8");
    const card = readFileSync("components/stages/stage1/assignment-summary-card.tsx", "utf8");
    expect(intake).not.toContain("holdBeginForPaste");
    expect(card).not.toContain("holdForPaste");
    expect(card).not.toContain("Use Paste above first");
    const quick = confirm.slice(confirm.indexOf("if (isQuickConfirm(text))"), confirm.indexOf("The sheet named no sections"));
    expect(quick).toMatch(/currentAsk === "sources"[\s\S]*setPasteHeld\(true\)/);
    expect(quick).toMatch(/confirmLabel !== BEGIN_COACHING[\s\S]*void onConfirm\(\)/);
    expect(intake).toContain("setStancePaste(offer.text)");
  });

  it("#194 scopes Stage 2 paste to the current section and real read-backs", () => {
    const note = "The WPA put millions of people to work on public projects.";
    const other = "The Dust Bowl migration changed who the federal government reached.";
    const stage1 = stage1Log({
      assignment: "How did the New Deal expand federal power?",
      turns: [{ role: "pau", paras: ["In plain words, here's what it's asking. If anything's off, just tell me."] }, { role: "student", text: "looks good" }],
    });
    const mixed = [
      ...stage1,
      chatEntry("you", note, "n1", "sec-1")!,
      chatEntry("pau", noteReadBack(note), "rb1", "sec-1")!,
      chatEntry("you", "looks good", "y1", "sec-1")!,
      chatEntry("you", other, "n2", "sec-2")!,
      chatEntry("pau", noteReadBack(other), "rb2", "sec-2")!,
      chatEntry("you", "yes", "y2", "sec-2")!,
    ];
    expect(isPasteReadBack("Are you comfortable moving forward with this?", 2)).toBe(false);
    expect(isPasteReadBack(noteReadBack(note), 2)).toBe(true);
    const stage2Offers = pasteOffers(mixed, 2);
    expect(stage2Offers.every((offer) => offer.field === "section")).toBe(true);
    expect(stage2Offers.some((offer) => offer.sectionKey === "sec-1" && offer.text === note)).toBe(true);
    expect(stage2Offers.some((offer) => offer.sectionKey === "sec-2" && offer.text === other)).toBe(true);
  });

  it("#194 hides assignment Paste on Stage 2 reload and when no section is active", () => {
    const assignment = "How did the New Deal expand federal power through the WPA?";
    const readBack = "In plain words, here's what it's asking. If anything's off, just tell me.";
    const entries = [
      chatEntry("you", assignment, "assignment")!,
      chatEntry("pau", readBack, "rb")!,
      chatEntry("you", "looks good", "y")!,
    ];
    expect(confirmedStudentPaste(entries, 2)).toBeNull();
    const html = renderToStaticMarkup(createElement(ChatLog, { entries, stage: 2, activeSectionKey: null, onInsert: () => undefined }));
    expect(html).not.toContain("data-paste-insert");
  });

  it("#196 keeps Relief and the WPA as one Stage 1 section title", () => {
    const plans = plansFromStudentSections("Introduction, Relief and the WPA, Conclusion");
    expect(plans.map((plan) => plan.title)).toEqual(["Introduction", "Relief and the WPA", "Conclusion"]);
  });
});