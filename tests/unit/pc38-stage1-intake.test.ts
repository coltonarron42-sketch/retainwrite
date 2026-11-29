/**
 * PC-38 (Colton t265u, Nov 28, 2026): Stage 1 intake matches the SOP used for Angie's paper.
 * Upload first (photos, screenshots, PDFs, paste), no free-write gate, a read-back that names the
 * sections, length, citation style and what success looks like, the research-conversation opener
 * (ideas for the first section, or probing questions, or research leads), and autosave of the
 * assignment box so a refresh before Send loses nothing.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyRequirements, extractedField } from "@/lib/assignment/schema";
import { ASSIGNMENT_ACCEPT } from "@/lib/assignment/file-types";
import {
  ASSIGNMENT_DRAFT_FIELD,
  emptyAssignmentDraft,
  parseAssignmentDraft,
  reattachNote,
  restoreAssignmentDraft,
  serializeAssignmentDraft,
} from "@/lib/stage1/assignment-draft";
import { ASSIGNMENT_UPLOAD_HINT, PLACEHOLDERS } from "@/lib/stage1/chat-copy";
import { citationGapLine, readBackParas, readbackSections } from "@/lib/stage1/pau-pau";
import {
  classifyStartingPoint,
  hasIdea,
  IDEAS_CHECK_ASK,
  IDEAS_CHECK_ID,
  IDEAS_NUDGE_ID,
  ideasAck,
  ideasPlan,
  ideasSaid,
  researchWant,
} from "@/lib/stage1/starting-point";
import { toneIssues } from "@/lib/coach/tone";

const read = (p: string) => readFileSync(p, "utf8");
const a = (questionId: string, answerText: string) => ({ questionId, answerText });

/** An INTD600-style leadership paper (the Angie reference case). */
function leadershipCard() {
  const req = emptyRequirements();
  req.course = extractedField("INTD600", 0.9);
  req.paperType = extractedField("Leadership paper", 0.9);
  req.topic = extractedField("Analyze a real leader through one leadership style", 0.9);
  req.length = extractedField({ wordsMin: 1200, wordsMax: 1500, raw: "1,200-1,500 words" }, 0.9);
  req.structuralRequirements = extractedField(["Introduction with a clear thesis", "Conclusion", "References page"], 0.9);
  req.requiredSources = extractedField({ countMin: 3, types: "scholarly" }, 0.9);
  return req;
}

const plain = {
  ask: "You'll pick one real leader and show how they use one leadership style from Chapter 4.",
  mustInclude: ["one real leader", "a leadership style from Chapter 4", "specific examples"],
  graded: [],
};

describe("upload first, never a long typed answer", () => {
  it("photos, screenshots (png), PDFs and pasted text are all accepted", () => {
    for (const t of [".pdf", ".png", ".jpg", ".heic", ".docx", ".txt", "image/png", "application/pdf"]) expect(ASSIGNMENT_ACCEPT).toContain(t);
  });
  it("the upload screen says uploading beats typing", () => {
    expect(ASSIGNMENT_UPLOAD_HINT).toMatch(/Photos, screenshots, PDFs/);
    expect(ASSIGNMENT_UPLOAD_HINT).toMatch(/No need to type it all out/);
    expect(toneIssues(ASSIGNMENT_UPLOAD_HINT)).toEqual([]);
    const intake = read("components/stages/stage1/assignment-intake.tsx");
    expect(intake).toContain("{ASSIGNMENT_UPLOAD_HINT}");
  });
  it("no word-count gate on the short (north-star) Stage 1: only the confirmed card and read-back", () => {
    const route = read("app/api/papers/[paperId]/intake/complete/route.ts");
    const north = route.slice(route.indexOf("if (pctx.northstar) {"), route.indexOf("} else {\n    const blocked = legacyGate();"));
    expect(north).toContain("Confirm the summary of the assignment first.");
    expect(north).not.toMatch(/wordCount\(|words\s*</);
    expect(read("lib/voice/realtime/persona.ts")).toMatch(/never ask for a writing sample/);
  });
});

describe("the read-back: sections, length, citation style, what success looks like", () => {
  it("keeps the required parts even when the plain 'must include' list is set", () => {
    const text = readBackParas(leadershipCard(), { plain, seed: "x" }).join(" ");
    expect(text).toMatch(/1,200–1,500 word/);
    expect(text).toMatch(/You'll need .*a clear thesis in your introduction.*a conclusion.*a References page/);
    expect(text).toMatch(/A strong answer needs one real leader/);
    expect(text).toMatch(/If anything's off, just tell me in your own words/);
  });
  it("says the citation style when the sheet gives one", () => {
    const req = leadershipCard();
    req.citationStyle = extractedField("APA 7" as const, 0.9);
    const text = readBackParas(req, { plain, seed: "x" }).join(" ");
    expect(text).toMatch(/APA 7 format/);
    expect(text).not.toMatch(/didn't see a citation style/);
  });
  it("asks for the citation style (never guesses) when sources are required but no style is named", () => {
    expect(citationGapLine(leadershipCard(), null)).toMatch(/didn't see a citation style/);
    expect(readBackParas(leadershipCard(), { plain, seed: "x" }).join(" ")).toMatch(/didn't see a citation style/);
    // Not while Pau is asking for something else, and not for a paper with no sources.
    expect(citationGapLine(leadershipCard(), "sources")).toBeNull();
    const reflection = emptyRequirements();
    expect(citationGapLine(reflection, null)).toBeNull();
  });
  it("a part the 'must include' list already names isn't said twice", () => {
    expect(readbackSections(leadershipCard(), ["a References page with 3 sources"])).not.toContain("a References page");
    expect(readbackSections(leadershipCard(), [])).toContain("a References page");
  });
});

describe("the research conversation opener (t265u)", () => {
  it("asks about the first section and offers probing questions or research leads", () => {
    expect(IDEAS_CHECK_ASK).toMatch(/first section/);
    expect(IDEAS_CHECK_ASK).toMatch(/ask you a few questions/);
    expect(IDEAS_CHECK_ASK).toMatch(/research leads/);
    expect(IDEAS_CHECK_ASK).toMatch(/totally fine/);
    expect(toneIssues(IDEAS_CHECK_ASK)).toEqual([]);
    expect(PLACEHOLDERS[IDEAS_CHECK_ID]).toMatch(/research leads/);
  });
  it("reads what they want", () => {
    expect(researchWant("research leads please")).toBe("leads");
    expect(researchWant("idk, give me some options")).toBe("leads");
    expect(researchWant("the second one")).toBe("leads");
    expect(researchWant("ask me some questions")).toBe("probe");
    expect(researchWant("No ideas, can you ask me questions?")).toBe("probe");
    expect(researchWant("help me think")).toBe("probe");
    expect(researchWant("questions first, then leads")).toBe("probe");
    // An idea is an idea, even when it mentions questions or examples.
    expect(researchWant("Sam Walton and servant leadership")).toBeNull();
    expect(researchWant("I'd write about examples of my old manager")).toBeNull();
    expect(researchWant("no idea")).toBeNull();
    expect(researchWant("")).toBeNull();
  });
  it("a request isn't saved as their idea", () => {
    expect(hasIdea("ask me some questions")).toBe(false);
    expect(hasIdea("research leads please")).toBe(false);
    expect(hasIdea("Sam Walton, servant leadership")).toBe(true);
  });
  it("leads: noted, no nudge; questions: the one guiding question", () => {
    expect(ideasPlan([a(IDEAS_CHECK_ID, "research leads please")]).map((s) => s.id)).toEqual([IDEAS_CHECK_ID]);
    expect(ideasPlan([a(IDEAS_CHECK_ID, "ask me some questions")]).map((s) => s.id)).toEqual([IDEAS_CHECK_ID, IDEAS_NUDGE_ID]);
  });
  it("the choice is saved on the starting point and acknowledged plainly", () => {
    const leads = classifyStartingPoint(ideasSaid([a(IDEAS_CHECK_ID, "research leads please")]));
    expect(leads).toMatchObject({ kind: "no_clue", wants: "leads" });
    expect(leads.ideas).toBeUndefined();
    expect(ideasAck(leads)).toMatch(/Got it, research leads\./);
    const probe = classifyStartingPoint(ideasSaid([a(IDEAS_CHECK_ID, "ask me some questions"), a(IDEAS_NUDGE_ID, "skip")]));
    expect(probe).toMatchObject({ kind: "no_clue", wants: "probe" });
    expect(ideasAck(probe)).toMatch(/a few questions/);
    // An idea after the questions is their idea.
    const idea = classifyStartingPoint(ideasSaid([a(IDEAS_CHECK_ID, "ask me some questions"), a(IDEAS_NUDGE_ID, "Sam Walton and servant leadership")]));
    expect(idea.kind).toBe("has_ideas");
    expect(idea.wants).toBeUndefined();
    for (const line of [ideasAck(leads), ideasAck(probe)]) expect(toneIssues(line)).toEqual([]);
  });
});

describe("autosave of the assignment box (survives a refresh before Send)", () => {
  it("never uses a stage1: key (that would flip a fresh paper to the old Stage 1 plan)", () => {
    expect(ASSIGNMENT_DRAFT_FIELD.startsWith("stage1:")).toBe(false);
    expect(read("app/api/papers/[paperId]/intake/brief/route.ts")).toContain('.like("field_key", "stage1:%")');
  });
  it("round-trips text and attached file names", () => {
    const raw = serializeAssignmentDraft({ text: "Write 1200 words on a leader", files: ["sheet.pdf", "page2.png"] });
    expect(parseAssignmentDraft(raw)).toEqual({ text: "Write 1200 words on a leader", files: ["sheet.pdf", "page2.png"] });
    expect(serializeAssignmentDraft({ text: "  ", files: [] })).toBe("");
    expect(parseAssignmentDraft("")).toBeNull();
    expect(parseAssignmentDraft("plain old text")).toEqual({ text: "plain old text", files: [] });
    expect(emptyAssignmentDraft({ text: "", files: [] })).toBe(true);
  });
  it("the newer of the device and server copies wins", () => {
    const local = { text: serializeAssignmentDraft({ text: "newer", files: [] }), at: Date.parse("2026-11-28T10:00:00Z") };
    const server = { text: serializeAssignmentDraft({ text: "older", files: [] }), updatedAt: "2026-11-28T09:00:00Z" };
    expect(restoreAssignmentDraft(local, server)?.text).toBe("newer");
    expect(restoreAssignmentDraft(null, server)?.text).toBe("older");
    expect(restoreAssignmentDraft(null, null)).toBeNull();
  });
  it("files attached before the reload are named so they can be re-added", () => {
    expect(reattachNote([])).toBeNull();
    expect(reattachNote(["sheet.pdf"], true)).toBe("Before the page reloaded you'd attached sheet.pdf. Tap + to add it again; your text is still here.");
    expect(reattachNote(["a.pdf", "b.png", "c.png"])).toMatch(/a\.pdf, b\.png and 1 more\. Tap \+ to add them again\.$/);
  });
  it("the intake restores, autosaves and clears the box on Send", () => {
    const intake = read("components/stages/stage1/assignment-intake.tsx");
    expect(intake).toContain("restoreAssignmentDraft(readLocalDraft(paperId, ASSIGNMENT_DRAFT_FIELD), server)");
    expect(intake).toContain("persistField(paperId, { fieldKey: ASSIGNMENT_DRAFT_FIELD, text })");
    expect(intake).toContain('persistField(paperId, { fieldKey: ASSIGNMENT_DRAFT_FIELD, text: "" })');
  });
});
