import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { recapScreenLines, recapTeachFor, sectionRecapLines } from "@/lib/coaching/sectionRecap";
import { openMyPapers } from "@/lib/stages/open-papers";

describe("QA 92a0004 minor fixes", () => {
  it("#211 live recap uses sentence-case line 1 from recapScreenLines", () => {
    const job = "This part develops one piece of the argument.";
    const card = recapTeachFor({ concept: "servant leadership", title: "Body", job })!;
    const lines = recapScreenLines({
      recap: "ask",
      concept: "servant leadership",
      title: "Body",
      job,
      taught: { concept: card.concept, parts: card.parts, definition: card.definition },
    });
    expect(lines[0]).toMatch(/^Servant leadership covers /);
    expect(sectionRecapLines(card)[0]).toBe(lines[0]);
    const chat = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
    expect(chat).toContain("recapScreenLines");
    expect(chat).toContain("turnTrailing");
  });

  it("#223 openMyPapers persists ready before redirect", async () => {
    const order: string[] = [];
    openMyPapers({
      opening: () => order.push("open"),
      beforePush: async () => {
        order.push("ready");
      },
      push: () => order.push("push"),
      save: async () => {
        order.push("save");
        return true;
      },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual(["open", "ready", "push", "save"]);
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    expect(loop).toContain("beforePush:");
    const recap = loop.slice(loop.indexOf("async function onRecapChoice"), loop.indexOf("async function onNamedSections"));
    expect(recap).toContain("await persistField");
    expect(recap).not.toContain('router.push("/app")');
    expect(recap.search(/await persistField/)).toBeLessThan(recap.search(/enterDraftingInChat\(\)/));
  });

  it("#234 confirm turn does not append a live Lesson link bubble", () => {
    const chat = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
    const confirm = chat.slice(chat.indexOf('case "confirm"'), chat.indexOf('case "logic_opener"'));
    expect(confirm).not.toContain("Lesson link:");
    expect(confirm).not.toContain("lessonLinkFor");
  });
});