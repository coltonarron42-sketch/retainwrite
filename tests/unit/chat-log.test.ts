import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChatLog } from "@/components/stages/chat-log";
import { StanceChat, type StanceHandlers } from "@/components/stages/loop/stance-chat";
import { persistedCoachingLog, replyBoxAfterPaste, sectionConfirmPaste, withReadBackTurn } from "@/lib/coaching/chat-log";
import {
  applyPaste,
  chatEntry,
  confirmedStudentPaste,
  entriesFromTranscript,
  logicCardEntry,
  logicCardText,
  settleLogicCards,
  mergeChatLog,
  parseChatLog,
  pasteOffers,
  serializeChatLog,
  stage1Log,
  type ChatLogEntry,
} from "@/lib/coaching/chat-log";
import { RECAP_ASK } from "@/lib/coaching/sectionRecap";
import { mergeTranscript } from "@/lib/stages/stance-turn";
import { LOGIC_ALERT_LABEL, LOGIC_STRONG_DETAIL, LOGIC_STRONG_HEADLINE, OFF_TOPIC_ASIDE } from "@/lib/coaching/logicCheck";
import { noteReadBack } from "@/lib/coaching/researchCopy";
import { readFileSync } from "node:fs";

const PROMPT = "How did the New Deal expand federal power?";

function thread(): ChatLogEntry[] {
  return [
    chatEntry("you", "I think the New Deal expanded federal power through programs like the WPA.", "s1", "sec-1")!,
    chatEntry("pau", "So you said the New Deal expanded federal power through programs like the WPA. Looks good?", "p1", "sec-1")!,
    chatEntry("you", "looks good", "y1", "sec-1")!,
  ];
}

describe("conversation log", () => {
  it("keeps the student's voice turn and Pau's reply, and reloads them", () => {
    const saved = entriesFromTranscript([
      { who: "you", text: "The WPA put people to work." },
      { who: "pau", text: "Tell me more about that." },
      { who: "pick", text: "Yes, lock it in" },
    ]);
    expect(saved.map((entry) => entry.who)).toEqual(["you", "pau", "you"]);
    expect(saved.at(-1)?.text).toBe("Yes, lock it in");
    const live = [chatEntry("you", "The WPA put people to work.", "dup")!, chatEntry("pau", "What did that change?", "p2")!];
    const merged = mergeChatLog(saved, live);
    expect(merged.map((entry) => entry.text)).toEqual([
      "The WPA put people to work.",
      "Tell me more about that.",
      "Yes, lock it in",
      "What did that change?",
    ]);
    const again = parseChatLog(serializeChatLog(merged));
    expect(again.map((entry) => entry.text)).toEqual(merged.map((entry) => entry.text));
  });

  it("keeps a later idk and a repeated recap ask as their own turns", () => {
    const intro = chatEntry("you", "idk", "t:intro:1", "intro")!;
    const body = chatEntry("you", "idk", "t:body:4", "body")!;
    const againIdk = chatEntry("you", "idk", "t:body:6", "body")!;
    const offer = chatEntry("pau", "If it would help, I can show a few research leads for this section, or we can keep going with what you have. Want the leads?", "offer", "body")!;
    const asks = ["intro", "body", "close"].map((key, index) => chatEntry("pau", RECAP_ASK, `ask:${key}:${index}`, key)!);
    const once = mergeChatLog([], [intro, body, againIdk, offer, ...asks]);
    expect(once.filter((entry) => entry.text === "idk")).toHaveLength(3);
    expect(once.filter((entry) => entry.text === RECAP_ASK)).toHaveLength(3);
    expect(once.filter((entry) => entry.text === offer.text)).toHaveLength(1);
    const reloaded = mergeChatLog(parseChatLog(serializeChatLog(once)), [intro, body, againIdk, offer, ...asks]);
    expect(reloaded.filter((entry) => entry.text === "idk")).toHaveLength(3);
    expect(reloaded.filter((entry) => entry.text === RECAP_ASK)).toHaveLength(3);
  });

  it("keeps a later job-teach ask, and still collapses the same Pau line passed twice in one turn", () => {
    const ask = "What's your idea, in your own words?";
    const job = "Show one program the New Deal used. That's what your body section has to make clear.";
    const transcript = [
      { who: "you", text: "idk", k: "body" },
      { who: "pau", text: "A claim in your body section can show one of these: a program, a change, or a result. Which of those is closest to what you want to say?", k: "body" },
      { who: "pau", text: ask, k: "body" },
      { who: "you", text: "idk", k: "body" },
      { who: "pau", text: "If it would help, I can show a few research leads for this section. Want the leads?", k: "body" },
      { who: "you", text: "idk", k: "body" },
      { who: "pau", text: job, k: "body" },
      { who: "pau", text: ask, k: "body" },
    ];
    const turns = entriesFromTranscript(transcript);
    const echoed = mergeChatLog([], [...turns, chatEntry("pau", ask, "now:body:1", "body")!, chatEntry("pau", job, "now:body:0", "body")!]);
    expect(echoed.filter((entry) => entry.text === ask)).toHaveLength(2);
    expect(echoed.filter((entry) => entry.text === job)).toHaveLength(1);
    const again = mergeChatLog(parseChatLog(serializeChatLog(echoed)), [...turns, chatEntry("pau", ask, "now:body:1", "body")!]);
    expect(again.filter((entry) => entry.text === ask)).toHaveLength(2);
    const once = mergeChatLog([], [
      ...entriesFromTranscript([{ who: "pau", text: ask, k: "body" }]),
      chatEntry("pau", ask, "now:body:0", "body")!,
      chatEntry("pau", ask, "aside:body:0", "body")!,
    ]);
    expect(once.filter((entry) => entry.text === ask)).toHaveLength(1);
  });

  it("keeps three idk turns through a save and does not double a Pau line", () => {
    const idk = (id: string) => chatEntry("you", "idk", id, "body")!;
    const teach = "A claim in your introduction can show one of these. What's your idea, in your own words?";
    const aside = "This doesn't yet speak to what the assignment asks.";
    const transcript = [
      { who: "you", text: "idk", k: "body" },
      { who: "pau", text: teach, k: "body" },
      { who: "you", text: "idk", k: "body" },
      { who: "you", text: "idk", k: "body" },
      { who: "pau", text: aside, k: "body" },
    ];
    const live = mergeChatLog([], [
      ...entriesFromTranscript(transcript),
      chatEntry("pau", teach, "now:body:0", "body")!,
      chatEntry("pau", aside, "aside:body:0", "body")!,
    ]);
    expect(live.filter((entry) => entry.text === "idk")).toHaveLength(3);
    expect(live.filter((entry) => entry.text === teach)).toHaveLength(1);
    expect(live.filter((entry) => entry.text === aside)).toHaveLength(1);
    const saved = persistedCoachingLog({ transcript, asideParas: [aside], asideSectionKey: "body" });
    const again = persistedCoachingLog({
      earlier: parseChatLog(serializeChatLog(saved)),
      transcript,
      asideParas: [aside],
      asideSectionKey: "body",
    });
    expect(again.filter((entry) => entry.text === "idk")).toHaveLength(3);
    expect(again.filter((entry) => entry.text === aside)).toHaveLength(1);
    const kept = mergeTranscript(
      [{ k: "body", who: "you", text: "idk" }, { k: "body", who: "pau", text: teach }],
      [
        { k: "body", who: "you", text: "idk" },
        { k: "body", who: "pau", text: teach },
        { k: "body", who: "you", text: "idk" },
        { k: "body", who: "you", text: "idk" },
        { k: "body", who: "pau", text: teach },
      ],
    );
    expect(kept.filter((line) => line.who === "you" && line.text === "idk")).toHaveLength(3);
    expect(kept.filter((line) => line.text === teach)).toHaveLength(1);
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
    expect(offer).toMatchObject({
      field: "section",
      text: "I think the New Deal expanded federal power through programs like the WPA.",
      messageId: "p1",
      sectionKey: "sec-1",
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

  it("keeps Paste on the Stage 1 read-back after looks good, using the typed assignment", () => {
    const assignment = "How did the New Deal expand federal power through the WPA and Social Security?";
    const readBack = "In plain words, here's what it's asking: how the New Deal expanded federal power. If anything's off, just tell me in your own words.";
    const entries = stage1Log({
      assignment,
      turns: [
        { role: "pau", paras: [readBack] },
        { role: "student", text: "looks good" },
      ],
    });
    const offer = confirmedStudentPaste(entries, 1);
    expect(offer?.text).toBe(assignment);
    expect(offer?.text).not.toMatch(/In plain words|If anything's off/);
    expect(offer?.field).toBe("assignment");
    let box = "";
    box = applyPaste(box, offer!.text);
    expect(box).toBe(assignment);
    box = `${box} still editable`;
    expect(applyPaste(box, offer!.text)).toBe(box);
    const html = renderToStaticMarkup(
      createElement(ChatLog, { entries, stage: 1, onInsert: () => undefined }),
    );
    expect(html).toContain("data-paste-insert");
    expect(html).toContain("Paste into the assignment");
    expect(html).toContain("data-copy-message");
    expect(html).toContain(assignment);
    expect(html).toContain("how the New Deal expanded federal power");
  });

  it("pastes the assignment after a later chat message, and leaves that text editable", () => {
    const assignment = "How did the New Deal expand federal power through the WPA and Social Security?";
    const sections = "Introduction, Relief and the WPA, and Conclusion";
    const readBack = "In plain words, here's what it's asking: how the New Deal expanded federal power. If anything's off, just tell me in your own words.";
    const entries = stage1Log({
      assignment,
      turns: [
        { role: "pau", paras: [readBack] },
        { role: "student", text: sections },
        { role: "pau", paras: ["Got it. We'll work through Introduction, Relief and the WPA, and Conclusion."] },
        { role: "student", text: "looks good" },
      ],
      extra: [chatEntry("you", sections, "later")!],
    });
    const readAt = entries.findIndex((entry) => entry.text.includes("In plain words"));
    const assignAt = entries.findIndex((entry) => entry.id === "assignment");
    expect(assignAt).toBeGreaterThanOrEqual(0);
    expect(assignAt).toBeLessThan(readAt);
    expect(entries.findIndex((entry) => entry.text === sections)).toBeGreaterThan(readAt);
    const offer = confirmedStudentPaste(entries, 1);
    expect(offer?.field).toBe("assignment");
    expect(offer?.text).toBe(assignment);
    expect(offer?.text).not.toContain("Relief and the WPA");
    let box = applyPaste("", offer!.text);
    expect(box).toBe(assignment);
    box = `${box} still editable`;
    expect(box.startsWith(assignment)).toBe(true);
    expect(applyPaste(box, offer!.text)).toBe(box);
    const intake = readFileSync("components/stages/stage1/assignment-intake.tsx", "utf8");
    const insert = intake.slice(intake.indexOf("onInsert={(offer)"), intake.indexOf("onInsert={(offer)") + 220);
    expect(insert).toContain("setStancePaste(offer.text)");
    expect(insert).not.toContain("confirmCard");
    expect(insert).not.toContain("onConfirm");
  });

  it("uses a voice transcript when the assignment box is empty", () => {
    const spoken = "The New Deal expanded federal power through programs like the WPA.";
    const entries = stage1Log({
      assignment: "",
      turns: [
        { role: "pau", paras: ["In plain words, here's what it's asking. If anything's off, just tell me in your own words."] },
        { role: "student", text: "looks good" },
      ],
      extra: [chatEntry("you", spoken, "voice")!],
    });
    expect(confirmedStudentPaste(entries, 1)?.text).toBe(spoken);
  });

  it("does not turn a Stage 2 lock question into a paste, and still pastes a confirmed section note", () => {
    const note = "The WPA put millions of people to work on public projects.";
    const lock = [
      chatEntry("you", note, "s")!,
      chatEntry("pau", "Want to lock it in?", "p")!,
      chatEntry("you", "looks good", "y")!,
    ];
    expect(confirmedStudentPaste(lock, 2)).toBeNull();
    expect(
      confirmedStudentPaste(
        [
          chatEntry("you", note, "s", "sec-1")!,
          chatEntry("pau", "Are you comfortable moving forward with this?", "p", "sec-1")!,
          chatEntry("you", "looks good", "y", "sec-1")!,
        ],
        2,
      ),
    ).toBeNull();
    const moving = confirmedStudentPaste(
      [
        chatEntry("you", note, "s", "sec-1")!,
        chatEntry("pau", `Your note: ${note} Are you comfortable moving forward with this?`, "p", "sec-1")!,
        chatEntry("you", "looks good", "y", "sec-1")!,
      ],
      2,
    );
    expect(moving?.text).toBe(note);
    expect(moving?.sectionKey).toBe("sec-1");
    expect(moving?.text).not.toMatch(/comfortable moving forward/);
    const read = [
      chatEntry("you", note, "s", "sec-1")!,
      chatEntry("pau", "So you said the WPA put millions of people to work. Does that look right?", "p", "sec-1")!,
      chatEntry("you", "looks good", "y", "sec-1")!,
    ];
    const offer = confirmedStudentPaste(read, 2);
    expect(offer?.field).toBe("section");
    expect(offer?.sectionKey).toBe("sec-1");
    expect(offer?.text).toBe(note);
    const html = renderToStaticMarkup(createElement(ChatLog, { entries: read, stage: 2, onInsert: () => undefined }));
    expect(html).toContain("data-paste-insert");
    expect(html).toContain('data-paste-section="sec-1"');
    expect(html).toContain("Paste into this section");
  });

  it("shows a logic card in the thread", () => {
    const line = logicCardEntry({ tier: "strong", reason: "The sky is green and that proves the New Deal failed." });
    expect(line?.text).toContain("Hold up. This needs a fix before you move on.");
    expect(line?.text).toContain("This claim doesn't hold up as written.");
    const merged = mergeChatLog(
      [chatEntry("pau", "Back to Lasting Legacy. Your call is below.", "resume")!],
      line ? [line] : [],
    );
    expect(merged.map((entry) => entry.text).join(" ")).toMatch(/Back to Lasting Legacy/);
    expect(merged.map((entry) => entry.text).join(" ")).toMatch(/Hold up/);
  });

  it("keeps the lock path and feeds the real student text into the thread", () => {
    const chat = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
    const send = chat.slice(chat.indexOf("async function sendNow"));
    const confirm = send.slice(send.indexOf('case "confirm"'), send.indexOf('case "logic_opener"'));
    expect(confirm).toContain("h.confirm(");
    expect(chat).toContain("earlierLog");
    expect(chat).toContain("settleLogicCards");
    expect(chat).toContain("onPasteOffer");
    const intake = readFileSync("components/stages/stage1/assignment-intake.tsx", "utf8");
    expect(intake).toContain("stage1Log");
    expect(intake).toContain("assignment: rawText || sentMessage?.text");
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    expect(loop).toContain("earlierLog={earlierLog}");
    expect(loop).toContain("CHAT_LOG_KEY");
  });

  it("keeps Paste usable across the Stage 2 handoff and aims it at the confirmed section", () => {
    const assignment = "How did the New Deal expand federal power through the WPA and Social Security?";
    const stage1 = stage1Log({
      assignment,
      turns: [
        { role: "pau", paras: ["In plain words, here's what it's asking. If anything's off, just tell me in your own words."] },
        { role: "student", text: "looks good" },
      ],
    });
    const offer = confirmedStudentPaste(stage1, 1);
    expect(offer?.field).toBe("assignment");
    expect(offer?.sectionKey).toBeNull();
    expect(applyPaste("", offer!.text)).toBe(assignment);
    const note = "The WPA put millions of people to work on public projects.";
    const other = "The Dust Bowl migration changed who the federal government reached.";
    const mixed = [
      ...stage1,
      chatEntry("you", note, "n1", "sec-1")!,
      chatEntry("pau", "So you said the WPA put millions of people to work. Does that look right?", "rb1", "sec-1")!,
      chatEntry("you", "yes", "y2", "sec-1")!,
      chatEntry("you", other, "n2", "sec-2")!,
      chatEntry("pau", "Reading that back: the Dust Bowl migration changed who the government reached. Look right?", "rb2", "sec-2")!,
      chatEntry("you", "yes", "y3", "sec-2")!,
    ];
    const offers = pasteOffers(mixed, 2);
    const first = offers.find((item) => item.sectionKey === "sec-1");
    const second = offers.find((item) => item.sectionKey === "sec-2");
    expect(first?.text).toBe(note);
    expect(second?.text).toBe(other);
    expect(first?.text).not.toBe(second?.text);
    const card = logicCardEntry({ tier: "strong", reason: "The sky is green and that proves the New Deal failed." })!;
    const stored = parseChatLog(serializeChatLog([{ ...card, id: "logic:sec-1:logic:strong", sectionKey: "sec-1" }]));
    expect(stored[0]?.text).toContain("Hold up. This needs a fix before you move on.");
    expect(stored[0]?.sectionKey).toBe("sec-1");
    const confirm = readFileSync("components/stages/stage1/pau-pau-confirm.tsx", "utf8");
    const quick = confirm.slice(confirm.indexOf("if (isQuickConfirm(text))"), confirm.indexOf("The sheet named no sections"));
    expect(quick).toMatch(/currentAsk === "sources"[\s\S]*setPasteHeld\(true\)/);
    expect(quick).toMatch(/confirmLabel !== BEGIN_COACHING[\s\S]*void onConfirm\(\)/);
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    expect(loop).toContain("offer.sectionKey");
    expect(loop).toContain("assignmentText: nextText");
    expect(loop).toContain("sectionLogicCards(item)");
    expect(readFileSync("components/stages/stage1/assignment-intake.tsx", "utf8")).toContain("setStancePaste(offer.text)");
    expect(readFileSync("components/stages/loop/stance-chat.tsx", "utf8")).toContain('!line.startsWith("Your note:")');
    expect(loop).toContain("fieldKey: CHAT_LOG_KEY");
    const readBack = noteReadBack(note);
    const confirmed = entriesFromTranscript([
      { who: "you", text: note, k: "sec-1" },
      { who: "pau", text: readBack, k: "sec-1" },
      { who: "pick", text: "Yes, lock it in", k: "sec-1" },
    ]);
    const locked = confirmedStudentPaste(confirmed, 2);
    expect(locked?.sectionKey).toBe("sec-1");
    expect(locked?.text).toBe(note);
    expect(locked?.text).not.toContain("Your note:");
    const reason = "The sky is green and that proves the New Deal failed.";
    const strong = logicCardText({ tier: "strong", reason })!;
    expect(strong).toContain("Logic alert:");
    expect(strong).toContain("Hold up. This needs a fix before you move on.");
    expect(strong).toContain("This claim doesn't hold up as written.");
    expect(strong).toContain(reason);
    const opener = "Let's pressure-test it. Does it hold up for you?";
    const doubled = [
      chatEntry("pau", opener, "open", "sec-1")!,
      chatEntry("pau", "A thought before you move on: Social Security still exists today.", "colon", "sec-1")!,
      chatEntry("pau", "A thought before you move on Social Security still exists today.", "plain", "sec-1")!,
    ];
    const moderate = logicCardText({ tier: "moderate", reason: "Social Security still exists today." })!;
    const once = settleLogicCards(doubled, [{ sectionKey: "sec-1", text: moderate }]);
    expect(once.filter((entry) => entry.text.includes("A thought before you move on"))).toHaveLength(1);
    expect(once[0]?.text).toBe(opener);
    expect(once[1]?.text).toBe(moderate);
    const again = settleLogicCards(parseChatLog(serializeChatLog(once)), [{ sectionKey: "sec-1", text: moderate }]);
    expect(again.map((entry) => entry.text)).toEqual(once.map((entry) => entry.text));
  });
});

describe("confirm Paste on the real Stage 2 screen", () => {
  const note = "The WPA put millions of people to work on public projects.";
  const other = "The Dust Bowl migration changed who the federal government reached.";
  const handlers = new Proxy({}, { get: () => () => undefined }) as unknown as StanceHandlers;
  const sec = (key: string, title: string, status: string, ideas: string[]) => ({
    key,
    title,
    needs: "One part of the argument",
    mode: "lesson" as const,
    status,
    concept: null,
    teachAspect: null,
    chosenLead: null,
    logic: null,
    ideas,
  });
  function screen(
    active: number,
    sections: ReturnType<typeof sec>[],
    transcript: { k: string; who: "you" | "pau" | "pick"; text: string }[],
    kind: "confirm" | "locked_in" = "confirm",
  ) {
    return renderToStaticMarkup(
      createElement(StanceChat, {
        paperId: "00000000-0000-4000-8000-000000000000",
        intro: { heading: "How did the New Deal expand federal power?", body: "One section at a time." },
        promptType: "lesson",
        sections,
        active,
        kind,
        card: null,
        followUpCard: null,
        mirrorAsk: "",
        triggers: null,
        activeTrigger: null,
        safetyNote: "",
        batch: null,
        transcript,
        aside: null,
        classify: async () => "content" as const,
        onAside: () => undefined,
        onPasteOffer: () => undefined,
        idea: "",
        onIdea: () => undefined,
        onPaste: () => undefined,
        onDrop: () => undefined,
        thinNote: null,
        noteStatus: "idle",
        skipped: [],
        voiceNote: null,
        handlers,
      } as Parameters<typeof StanceChat>[0]),
    );
  }

  it("offers Paste on section 1 and section 2 before lock, and fills only that section's note", () => {
    const intro = sec("intro", "Introduction", "open", [note]);
    const body = sec("body", "Putting People to Work", "open", [other]);
    const first = screen(0, [intro, body], [
      { k: "intro", who: "you", text: note },
      { k: "intro", who: "pau", text: noteReadBack(note) },
    ]);
    expect(first).toContain('data-paste-section="intro"');
    expect(first.indexOf("data-paste-insert")).toBeLessThan(first.indexOf("Yes, lock it in"));
    expect(first.slice(first.indexOf("data-chat-log"))).not.toContain("data-paste-insert");
    const introOffer = sectionConfirmPaste("intro", note);
    expect(introOffer?.text).toBe(note);
    expect(sectionConfirmPaste("intro", noteReadBack(note))).toBeNull();
    expect(replyBoxAfterPaste(introOffer!, "intro")).toBe(note);
    expect(replyBoxAfterPaste(introOffer!, "body")).toBeNull();
    expect(applyPaste(note, note)).toBe(note);

    const second = screen(1, [sec("intro", "Introduction", "confirmed", [note]), body], [
      { k: "intro", who: "you", text: note },
      { k: "intro", who: "pau", text: noteReadBack(note) },
      { k: "intro", who: "pick", text: "Yes, lock it in" },
      { k: "body", who: "you", text: other },
      { k: "body", who: "pau", text: noteReadBack(other) },
    ]);
    expect(second).toContain('data-paste-section="body"');
    expect(second).not.toContain('data-paste-section="intro"');
    expect(second.indexOf("data-paste-insert")).toBeLessThan(second.indexOf("Yes, lock it in"));
    expect(second.slice(second.indexOf("data-chat-log"))).not.toContain("data-paste-insert");
    expect(replyBoxAfterPaste(sectionConfirmPaste("body", other)!, "body")).toBe(other);
    expect(readFileSync("components/stages/loop/coaching-loop.tsx", "utf8")).toContain("replyBoxAfterPaste(offer, section?.key)");
  });

  it("hides Paste after lock and on Ready", () => {
    const intro = sec("intro", "Introduction", "confirmed", [note]);
    const body = sec("body", "Putting People to Work", "confirmed", [other]);
    const ready = screen(1, [intro, body], [
      { k: "intro", who: "you", text: note },
      { k: "intro", who: "pau", text: noteReadBack(note) },
      { k: "intro", who: "you", text: "yes" },
      { k: "body", who: "you", text: other },
      { k: "body", who: "pau", text: noteReadBack(other) },
      { k: "body", who: "you", text: "yes" },
    ], "locked_in");
    expect(ready).not.toContain("data-paste-insert");
  });
});

describe("a live strong card is one log line", () => {
  it("drops the detail and reason fragments that the reload never saved", () => {
    const reason = "The sky is green doesn't prove the New Deal expanded federal power.";
    const note = "The sky is green and that proves the New Deal expanded federal power.";
    const card = logicCardText({ tier: "strong", reason })!;
    const headline = `${LOGIC_ALERT_LABEL}: ${LOGIC_STRONG_HEADLINE}`;
    const earlier = chatEntry("pau", "Back to Putting People to Work. Your call is below.", "resume", "sec-1")!;
    const student = chatEntry("you", note, "you", "sec-1")!;
    const live = mergeChatLog(
      [earlier, student],
      [
        chatEntry("pau", headline, "now:sec-1:0", "sec-1")!,
        chatEntry("pau", LOGIC_STRONG_DETAIL, "now:sec-1:1", "sec-1")!,
        chatEntry("pau", reason, "now:sec-1:2", "sec-1")!,
      ],
    );
    const shown = settleLogicCards(live, [{ sectionKey: "sec-1", text: card }]);
    const reloaded = settleLogicCards(mergeChatLog([earlier, student], []), [{ sectionKey: "sec-1", text: card }]);
    expect(shown.map((entry) => entry.text)).toEqual(reloaded.map((entry) => entry.text));
    expect(shown.filter((entry) => entry.text === card)).toHaveLength(1);
    expect(shown.some((entry) => entry.text === LOGIC_STRONG_DETAIL)).toBe(false);
    expect(shown.some((entry) => entry.text === reason)).toBe(false);
    expect(shown.some((entry) => entry.text === note)).toBe(true);
    expect(shown[0]?.text).toBe(earlier.text);
    expect(card).toContain(LOGIC_STRONG_HEADLINE);
    expect(card).toContain(LOGIC_STRONG_DETAIL);
  });

  it("keeps the red card when a later moderate card is reloaded in the same section", () => {
    const sky = "The sky is green and that proves the New Deal expanded federal power.";
    const strongReason = "The sky is green doesn't prove the New Deal expanded federal power.";
    const moderateReason = "Claims about everyone are hard to back up.";
    const strong = logicCardText({ tier: "strong", reason: strongReason })!;
    const moderate = logicCardText({ tier: "moderate", reason: moderateReason })!;
    const opener = "Let's poke at the logic real quick. Feel solid?";
    const back = "Back to your introduction. Your call is below.";
    const aside = "This doesn't yet speak to what the assignment asks.";
    const saved = [
      chatEntry("you", sky, "sky", "intro")!,
      chatEntry("pau", strong, "logic:intro:strong", "intro")!,
      chatEntry("you", "The Denver Broncos won the Super Bowl in 2016.", "broncos", "intro")!,
      chatEntry("pau", aside, "aside", "intro")!,
      chatEntry("pau", opener, "open", "intro")!,
      chatEntry("pau", back, "back", "intro")!,
      chatEntry("you", "The New Deal worked because everyone got a job.", "every", "intro")!,
      chatEntry("pau", `A thought before you move on: ${moderateReason}`, "mod-live", "intro")!,
    ];
    const reloaded = settleLogicCards(parseChatLog(serializeChatLog(saved)), [{ sectionKey: "intro", text: moderate }]);
    expect(reloaded.map((entry) => entry.text)).toEqual([
      sky,
      strong,
      "The Denver Broncos won the Super Bowl in 2016.",
      aside,
      opener,
      back,
      "The New Deal worked because everyone got a job.",
      moderate,
    ]);
    expect(reloaded.some((entry) => entry.text.includes("Logic alert"))).toBe(true);
    expect(reloaded.findIndex((entry) => entry.text.includes(LOGIC_STRONG_HEADLINE))).toBeLessThan(
      reloaded.findIndex((entry) => entry.text === moderate),
    );
    expect(reloaded.filter((entry) => entry.text === opener)).toHaveLength(1);
    expect(reloaded.filter((entry) => entry.text === back)).toHaveLength(1);
  });

  it("keeps Back to your introduction after the resume line is written into the transcript", () => {
    const chat = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
    expect(chat).toContain('line.startsWith("Back to ")');
    expect(chat).toContain('tell?.("pau", resumeShown)');
    const back = "Back to your introduction. Your call is below.";
    const strong = logicCardText({ tier: "strong", reason: "The sky is green doesn't prove the New Deal expanded federal power." })!;
    const moderate = logicCardText({ tier: "moderate", reason: "Claims about everyone are hard to back up." })!;
    const transcript = [
      { who: "you", text: "The sky is green and that proves the New Deal expanded federal power.", k: "intro" },
      { who: "pau", text: strong, k: "intro" },
      { who: "pau", text: back, k: "intro" },
      { who: "you", text: "The New Deal worked because everyone got a job.", k: "intro" },
    ];
    const saved = persistedCoachingLog({ transcript, cards: [{ sectionKey: "intro", text: moderate }] });
    const again = persistedCoachingLog({
      earlier: parseChatLog(serializeChatLog(saved)),
      transcript,
      cards: [{ sectionKey: "intro", text: moderate }],
    });
    expect(again.filter((entry) => entry.text === back)).toHaveLength(1);
    expect(again.findIndex((entry) => entry.text.includes("Logic alert"))).toBeLessThan(again.findIndex((entry) => entry.text === back));
    expect(again.findIndex((entry) => entry.text === back)).toBeLessThan(again.findIndex((entry) => entry.text.includes("everyone got a job")));
  });
});

describe("a late Stage 1 brief still gets Paste", () => {
  const assignment = "How did the New Deal expand federal power through the WPA and Social Security?";
  const readBack = [
    "In plain words, here's what it's asking: how the New Deal expanded federal power.",
    "If anything's off, just tell me in your own words.",
  ];

  it("seeds the read-back after looks good and offers Paste", () => {
    const late = withReadBackTurn([{ role: "student", text: "looks good" }], readBack);
    expect(late.map((turn) => turn.role)).toEqual(["pau", "student"]);
    const again = withReadBackTurn(late, readBack);
    expect(again).toHaveLength(2);
    const log = stage1Log({ assignment, turns: late });
    const offer = confirmedStudentPaste(log, 1);
    expect(offer?.field).toBe("assignment");
    expect(offer?.text).toBe(assignment);
    expect(offer?.text).not.toMatch(/In plain words/);
  });

  it("does not duplicate the assignment when the saved log is reloaded", () => {
    const once = stage1Log({
      assignment,
      turns: [{ role: "student", text: "looks good" }, { role: "pau", paras: readBack }],
    });
    const reloaded = stage1Log({ assignment, turns: [{ role: "student", text: "looks good" }, { role: "pau", paras: readBack }], extra: once });
    expect(reloaded.filter((entry) => entry.who === "you" && entry.text === assignment)).toHaveLength(1);
    expect(reloaded.filter((entry) => entry.text === "looks good")).toHaveLength(1);
    expect(parseChatLog(serializeChatLog(reloaded)).filter((entry) => entry.text === assignment)).toHaveLength(1);
  });
});

describe("an off-task aside stays in the saved log", () => {
  it("keeps the aside sentence after a reload, along with the resume line only while it is live", () => {
    const transcript = [
      { who: "pau", text: "What example shows this section?", k: "body" },
      { who: "you", text: "The Denver Broncos won the Super Bowl in 2016.", k: "body" },
    ];
    const saved = persistedCoachingLog({
      transcript,
      asideParas: [OFF_TOPIC_ASIDE],
      asideSectionKey: "body",
    });
    expect(saved.some((entry) => entry.text === OFF_TOPIC_ASIDE)).toBe(true);
    const disk = parseChatLog(serializeChatLog(saved));
    expect(disk.some((entry) => entry.text === OFF_TOPIC_ASIDE)).toBe(true);
    const resume = "Back to the body. Your call is below.";
    const live = mergeChatLog(disk, [chatEntry("pau", resume, "now:body:0", "body")!]);
    expect(live.filter((entry) => entry.text === OFF_TOPIC_ASIDE)).toHaveLength(1);
    expect(live.some((entry) => entry.text === resume)).toBe(true);
    const reloaded = persistedCoachingLog({ earlier: disk, transcript, asideParas: [OFF_TOPIC_ASIDE], asideSectionKey: "body" });
    expect(reloaded.filter((entry) => entry.text === OFF_TOPIC_ASIDE)).toHaveLength(1);
    expect(reloaded.some((entry) => entry.text === resume)).toBe(false);
  });
});
