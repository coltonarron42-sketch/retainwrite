/**
 * An unsure reply ("not sure") is a teach-then-ask. Pau offers options about
 * the section and asks for the student's own idea. She never invents their
 * note or hands them a finished claim.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { keptIdeas } from "@/lib/coaching/thin";
import { unsureReply, unsureTeachAsk } from "@/lib/stages/stance-intent";

const read = (p: string) => readFileSync(p, "utf8");

describe("unsure reply", () => {
  it("matches a bare unsure reply and leaves a real claim alone", () => {
    for (const said of ["not sure", "Not sure.", "I'm not sure", "idk", "I don't know", "whatever", "no idea", "not sure what to write"]) {
      expect(unsureReply(said)).toBe(true);
    }
    expect(unsureReply("The New Deal created Social Security and that changed who the federal government helped.")).toBe(false);
    expect(unsureReply("not sure the WPA reached every town")).toBe(false);
  });

  it("teaches with options, then asks for their idea", () => {
    const lines = unsureTeachAsk("Setting the Stage");
    const text = lines.join(" ");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/\?$/);
    expect(lines[0]).toMatch(/program, a change, or a result/);
    expect(lines[0]).toMatch(/Setting the Stage/);
    expect(lines[1]).toMatch(/your own words/i);
    expect(text).not.toMatch(/you've already|want to lock|stage 2|i think|my note|my claim/i);
    expect(text).not.toMatch(/The New Deal|Social Security|the sky is green/);
  });

  it("is never kept as the student's note", () => {
    expect(keptIdeas(["not sure", "idk"])).toEqual([]);
  });

  it("is answered before any model call, with the scripted teach-then-ask", () => {
    const chat = read("components/stages/loop/stance-chat.tsx");
    const send = chat.slice(chat.indexOf("const noteRoute = studentNoteRoute"));
    expect(send.indexOf("unsureReply(text)")).toBeGreaterThan(-1);
    expect(send.indexOf("unsureReply(text)")).toBeLessThan(send.indexOf("props.classify(text, ask)"));
    expect(send).toContain('"unsure"');
    const loop = read("components/stages/loop/coaching-loop.tsx");
    const aside = loop.slice(loop.indexOf("async function onAside"), loop.indexOf("function onDiscuss"));
    expect(aside).toContain('forced === "unsure"');
    expect(aside).toContain("unsureTeachAsk(section.title)");
    expect(aside).toContain('forced === "vague" || forced === "off_task" || forced === "unsure" ? null');
  });
});
