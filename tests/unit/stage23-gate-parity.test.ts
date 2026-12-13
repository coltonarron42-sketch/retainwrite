/**
 * E (PLAN.md 9): Stages 2 and 3 became Pau chat turns. These tests pin the
 * advancement criteria to the old panels (tests/fixtures/coaching-loop-legacy.tsx.txt
 * is the pre-chat component, kept for reference).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { probeForThinNote } from "@/lib/coaching/thin";
import { stanceTurnParas } from "@/components/stages/loop/stance-chat";
import { outlineAsk } from "@/components/stages/loop/outline-chat";

const read = (p: string) => readFileSync(p, "utf8");
const loop = read("components/stages/loop/coaching-loop.tsx");
const stance = read("components/stages/loop/stance-chat.tsx");
const outline = read("components/stages/loop/outline-chat.tsx");

describe("E gate parity: transitions are the old ones", () => {
  it("a thin note is a soft line and does not stop the save", () => {
    expect(probeForThinNote("idk")).toBeTruthy();
    for (const fn of ["async function onMirrorSave", "async function onProbeSave"]) {
      const body = loop.slice(loop.indexOf(fn), loop.indexOf(fn) + 500);
      expect(body).toContain("probeForThinNote");
      expect(body).toContain("setThinNote");
      expect(body).not.toMatch(/setThinNote\([a-zA-Z]+\);\s*(restore\((idea|note)\);\s*)?return;/);
    }
  });
  it("stage 3 skeleton view is wired", () => {
    expect(loop).toContain("data-stage3-skeleton");
    expect(loop).not.toContain("<OutlineChat");
    expect(loop).not.toContain("async function finishOutline");
  });
  it("logic choices route as before (keep/pass continue; Continue anyway goes to confirm; revise reopens the probe)", () => {
    const body = loop.slice(loop.indexOf("function onLogicResult"), loop.indexOf("function onSkipSection"));
    expect(body).toContain('void continueAfterLogic("pass", more)');
    expect(body).toContain("afterContinueAnyway()");
    expect(body).not.toContain('void continueAfterLogic("continued", more)');
    expect(body).toContain('void continueAfterLogic("keep", more)');
    expect(body).toContain('updateSection(section.key, { loopStep: "probe", logicRevealed: false, logic: null }');
    const opener = loop.slice(loop.indexOf("function onLogicOpener"), loop.indexOf("function onLogicResult"));
    expect(opener).toContain('...(passed ? { status: "confirmed" as const } : {})');
  });
  it("tap hint is wired in stance chat", () => {
    expect(stance).toContain("setHint(TAP_HINT);");
  });
});

describe("E: chat model, persistence and the student's words", () => {
  it("Stage 2 and 3 render as Pau chats with the shared composer, voice header and slim row", () => {
    expect(loop).toContain("<StanceChat");
    expect(loop).toContain("data-stage3-skeleton");
    expect(loop).not.toContain("<OutlineChat");
    for (const src of [stance, outline]) {
      expect(src).toContain("<ChatHeader");
      expect(src).toContain("<ChatComposer");
      expect(src).toContain("<ComposerDock>");
      expect(src).toContain("<SpeakNew");
      expect(src.match(/<PauPauGroup/g)!.length).toBeGreaterThanOrEqual(2);
    }
    expect(loop).not.toContain("<TeachCardView");
    expect(loop).not.toContain("<LogicCheckpoint");
    expect(loop).not.toContain("title=\"Outline\"");
  });
  it("Stage 3 asks one section at a time and the box starts with the student's own Stance notes", () => {
    expect(outline).toContain("const notes = current ? keptIdeas(current.ideas).join(\"\\n\") : \"\";");
    const ask = outlineAsk({ key: "intro", title: "Introduction", needs: "Introduce the work", ideas: ["My own note"] }, true).join(" ");
    expect(ask).not.toContain("My own note");
  });
  it("Pau never fills the box with her own text (only the student's notes)", () => {
    const sets = [...loop.matchAll(/setIdea\((.*)\);/g)].map((m) => m[1]);
    expect(sets.length).toBeGreaterThan(3);
    for (const arg of sets) expect(arg).toMatch(/^(""|value|\(cur\) => \(cur\.trim\(\) === sent\.trim\(\) \? "" : cur\)|\(cur\) => \(cur\.trim\(\) \? cur : sent\)|\(cur\) => \(cur\.trim\(\) \? cur : unsent\)|\(cur\) => applyPaste\(cur, offer\.text\)|\(\) => applyPaste\("", offer\.text\)|keptIdeas\(section\.ideas\)\.at\(-1\) \?\? ""|revisionPrefill\(section\.ideas\))$/);
  });
  it("voice reads only Pau's words (lead names and the student's notes are not spoken)", () => {
    const section = { key: "body", title: "Body", needs: "x", mode: "lesson" as const, status: "open", concept: null, teachAspect: null, chosenLead: "Dr. Mary Carskadon", logic: null };
    const lead = stanceTurnParas("pick_lead", { section, card: null, mirrorAsk: "", activeTrigger: null }).join(" ");
    const confirm = stanceTurnParas("confirm", { section, card: null, mirrorAsk: "", activeTrigger: null }).join(" ");
    expect(lead + confirm).not.toContain("Carskadon");
  });
  it("the conversation is kept on the saved session so a reload rebuilds it", () => {
    const probe = loop.slice(loop.indexOf("async function onProbeSave"), loop.indexOf("function onNameLead"));
    expect(probe).toMatch(/const nextSession: Session = \{\s*\.\.\.session,\s*transcript,/);
    expect(loop).toContain("transcript={session.transcript ?? []}");
    expect(loop).toContain("outlineTranscript: appendLines(session.outlineTranscript, more)");
    // Stance taps (teach pick, lead pick, lock-in, logic) save the session too, in order, before any later save.
    const upd = loop.slice(loop.indexOf("function updateSection"), loop.indexOf("function log("));
    expect(upd).toContain("syncSession(next, key);");
    expect(loop).toMatch(/function syncSession[\s\S]*?if \(!persist \|\| stage !== 2\) return;[\s\S]*?syncChain\.current = syncChain\.current\.then/);
    expect(loop.match(/await syncChain\.current;/g)!.length).toBeGreaterThanOrEqual(2);
  });
});
