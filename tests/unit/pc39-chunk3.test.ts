// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { unzipSync } from "fflate";
import { SectionRead } from "@/components/papers/section-read";
import { SkeletonOverlay } from "@/components/skeleton/skeleton-dock";
import { planFromLockedSections } from "@/lib/drafting/locked-plan";
import { fundingLabel, paperHomeHref, paperListStatus } from "@/lib/papers/status";
import { exportFilename, studentDocx, studentPaperFromSaved, studentPdf } from "@/lib/papers/student-paper";
import { withPriorVoice, priorVoiceLine } from "@/lib/style/voice-capture";
import type { PaperSection } from "@/lib/skeleton/sections";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = (path: string) => readFileSync(path, "utf8");

describe("My Papers status and open target", () => {
  it("names the work, and a finished draft is Ready", () => {
    expect(paperListStatus({ current_stage: 1 })).toBe("Assignment");
    expect(paperListStatus({ current_stage: 2 })).toBe("Research");
    expect(paperListStatus({ current_stage: 2, resume: { screen: "drafting" } })).toBe("Drafting");
    expect(paperListStatus({ current_stage: 2 }, { hasDraft: true })).toBe("Drafting");
    expect(paperListStatus({ current_stage: 2, resume: { screen: "ready" } }, { hasDraft: true })).toBe("Ready");
    expect(fundingLabel({ is_free_paper: false, funded_by: "single" })).toBe("Single");
    expect(paperHomeHref("abc")).toBe("/app/papers/abc");
  });

  it("the paper title opens the skeleton, not a Continue into Stage 2 chat", () => {
    const dash = read("components/app/dashboard.tsx");
    expect(dash).toContain("paperHomeHref(paper.id)");
    expect(dash).toContain("paperListStatus");
    expect(dash).toContain("ExportActions");
    const exports = read("components/papers/export-actions.tsx");
    expect(exports).toContain("export?format=docx");
    expect(exports).toContain("export?format=pdf");
    expect(exports).toContain("Continue anyway");
    expect(exports).toContain("export/flow-offer");
    expect(exports).toContain("Run a flow check");
    expect(exports).toContain("Skip and export");
    expect(dash).not.toContain("continueHref");
    expect(dash).toContain("Start a new paper");
    const page = read("app/app/papers/[paperId]/page.tsx");
    expect(page).toContain("paperSectionsFromLoop");
    expect(page).not.toContain("stage/1");
  });
});

describe("locked-section drafting plan", () => {
  it("keeps the typed title and the student's ideas, and skips unfinished rows", () => {
    const plan = planFromLockedSections([
      { key: "intro", title: "introduction with thesis", kind: "intro", status: "confirmed", ideas: ["schools should start later"] },
      { key: "body", title: "body paragraphs with evidence", kind: "body", status: "open", ideas: ["not locked"] },
      { key: "end", title: "Conclusion", kind: "conclusion", status: "confirmed", ideas: ["restating the later start"] },
    ]);
    expect(plan.map((row) => row.title)).toEqual(["introduction with thesis", "Conclusion"]);
    expect(plan[0]?.notes).toEqual(["schools should start later"]);
    expect(plan[0]?.key).toBe("intro");
    expect(plan.some((row) => row.notes.includes("not locked"))).toBe(false);
  });

  it("the last section returns to My Papers and does not offer revision", () => {
    const src = read("components/stages/drafting/drafting-stage.tsx");
    expect(src).not.toContain("On to revision");
    expect(src).not.toContain("/stage/6");
    expect(src).toContain('last ? "ready" : "drafting"');
    expect(src).toContain("resumeScreenAfterEdit");
    expect(src).toContain("router.push(exitHref)");
    expect(src).toContain("Back to your papers");
    const route = read("app/app/papers/[paperId]/draft/page.tsx");
    expect(route).toContain("persistProgress={false}");
    expect(route).toContain('exitHref="/app"');
    expect(route).toContain("planForDrafting");
    expect(route).not.toContain("StageShell");
  });
});

describe("student export", () => {
  const paper = studentPaperFromSaved({
    title: "Later start",
    course: "English 101",
    due: "December 5",
    citationStyle: "APA 7",
    formattingRules: [],
    assignmentText: "Write an essay. Include a title page.",
    sections: [
      { key: "intro", title: "introduction with thesis" },
      { key: "body", title: "body paragraphs with evidence" },
    ],
    drafts: {
      intro: "Schools should start later because students are tired.",
      body: "",
    },
  });

  it("uses saved sentences only, keeps casing, and adds a title page when the assignment requires it", () => {
    expect(paper.titlePage).toBe(true);
    expect(paper.sections).toEqual([
      {
        key: "intro",
        title: "introduction with thesis",
        text: "Schools should start later because students are tired.",
      },
    ]);
    expect(JSON.stringify(paper)).not.toContain("not locked");
    expect(exportFilename(paper.title, "pdf")).toBe("later-start.pdf");
  });

  it("includes each locked sentence when that section has no drafted paragraph", () => {
    const locked = studentPaperFromSaved({
      title: "Later start",
      course: "English 101",
      citationStyle: "MLA",
      assignmentText: "Write an essay. No title page.",
      sections: [
        { key: "intro", title: "Introduction", status: "confirmed", ideas: ["The sky is green.", "Schools should start later."] },
        { key: "body", title: "Body", status: "confirmed", ideas: ["Tired students learn less in the first hour."] },
        { key: "counterargument", title: "Counterargument", status: "open", ideas: ["This one is not locked yet."] },
      ],
      drafts: {},
    });
    expect(locked.titlePage).toBe(false);
    expect(locked.studentName).toBeNull();
    expect(locked.sections).toEqual([
      { key: "intro", title: "Introduction", text: "Schools should start later." },
      { key: "body", title: "Body", text: "Tired students learn less in the first hour." },
    ]);
    const xml = new TextDecoder().decode(unzipSync(studentDocx(locked))["word/document.xml"]!);
    expect(xml).toContain("Introduction");
    expect(xml).toContain("Schools should start later.");
    expect(xml).toContain("Tired students learn less in the first hour.");
    expect(xml).not.toContain("The sky is green.");
    expect(xml).not.toContain("This one is not locked yet.");
    const pdf = new TextDecoder().decode(studentPdf(locked));
    expect(pdf).toContain("Schools should start later.");
    expect(pdf).toContain("Tired students learn less in the first hour.");
  });

  it("does not invent a title page when the assignment says not to", () => {
    const plain = studentPaperFromSaved({
      title: "Notes",
      citationStyle: "APA 7",
      assignmentText: "No title page.",
      sections: [{ key: "a", title: "A" }],
      drafts: { a: "My sentence." },
    });
    expect(plain.titlePage).toBe(false);
  });

  it("Word and PDF contain the student's sentence and not the empty section", () => {
    const xml = new TextDecoder().decode(unzipSync(studentDocx(paper))["word/document.xml"]!);
    expect(xml).toContain("Schools should start later because students are tired.");
    expect(xml).toContain("introduction with thesis");
    expect(xml).toContain("English 101");
    expect(xml).not.toContain("body paragraphs with evidence");
    const pdf = new TextDecoder().decode(studentPdf(paper));
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("Schools should start later because students are tired.");
    expect(pdf).not.toContain("body paragraphs with evidence");
  });
});

describe("prior voice profile", () => {
  it("keeps an earlier profile and does not ask for a new sample on a north-star paper", () => {
    const merged = withPriorVoice(
      [{ stage: 2, text: "This new paper starts with a fresh assignment.", pasteRatio: null }],
      "I already explained how I write in short sentences.\nThis new paper starts with a fresh assignment.",
    );
    expect(merged.map((piece) => piece.text)).toEqual([
      "I already explained how I write in short sentences.",
      "This new paper starts with a fresh assignment.",
    ]);
    expect(priorVoiceLine("I already explained how I write in short sentences.")).toMatch(/short sentences/);
    const intake = read("components/stages/stage1/assignment-intake.tsx");
    expect(intake).toContain("buildStage1CoachingPlan(answers)");
    expect(read("lib/papers/account.ts")).not.toContain("voice_profiles");
    expect(read("lib/server/voice/capture.ts")).toContain("withPriorVoice");
  });
});

describe("nav", () => {
  it("the logo goes home and login lands on My Papers", () => {
    expect(read("components/app/paper-session-header.tsx")).toContain('href="/"');
    expect(read("app/page.tsx")).toContain('href="/"');
    expect(read("components/marketing/site-header.tsx")).toContain('href="/"');
    expect(read("app/auth/actions.ts")).toContain('redirect("/")');
    expect(read("components/auth/login-form.tsx")).toContain('nextPath = "/app"');
  });
});

const rows: PaperSection[] = [
  { id: "intro", kicker: null, title: "introduction with thesis", group: "intro", sectionKey: "intro", completed: true, preview: ["later start"], notes: ["schools should start later"] },
  { id: "body", kicker: null, title: "body paragraphs with evidence", group: "body", sectionKey: "body", completed: false, preview: [] },
];

describe("read-only section", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
  });

  it("shows the student's sentence and Edit this section, without inventing the empty one", () => {
    act(() => {
      root.render(
        createElement(SectionRead, {
          title: "introduction with thesis",
          text: "Schools should start later because students are tired.",
          editHref: "/app/papers/p/draft?section=intro",
          onBack: () => undefined,
        }),
      );
    });
    expect(document.querySelector("[data-skeleton-title]")?.textContent).toBe("introduction with thesis");
    expect(document.querySelector("[data-section-written]")?.textContent).toContain("Schools should start later");
    expect(document.querySelector("[data-edit-section]")?.getAttribute("href")).toBe("/app/papers/p/draft?section=intro");
    expect(document.body.textContent).not.toContain("Your notes");
    expect(document.body.textContent).not.toContain("On to revision");
  });

  it("a locked section shows that sentence as the section, not a second notes list", () => {
    act(() => {
      root.render(
        createElement(SectionRead, {
          title: "Body",
          text: "Tired students learn less in the first hour.",
          editHref: "/app/papers/p/draft?section=body",
          onBack: () => undefined,
        }),
      );
    });
    expect(document.querySelector("[data-section-unwritten]")).toBeNull();
    expect(document.querySelector("[data-section-written]")?.textContent).toContain("Tired students learn less");
    expect(document.body.textContent).not.toContain("You haven't written this section yet.");
    expect(document.body.textContent).not.toContain("Your notes");
  });

  it("Back to the skeleton runs on the first click", () => {
    const onBack = vi.fn();
    act(() => {
      root.render(
        createElement(SectionRead, {
          title: "Lasting Legacy",
          text: "",
          editHref: "/app/papers/p/draft?section=lasting",
          onBack,
        }),
      );
    });
    const back = document.querySelector<HTMLButtonElement>("[data-section-back]");
    back?.click();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("an unfinished skeleton row is not a button", () => {
    act(() => {
      root.render(
        createElement(SkeletonOverlay, {
          sections: rows,
          waiting: null,
          direction: null,
          interactive: (row: PaperSection) => Boolean(row.completed),
          onOpen: () => undefined,
          onClose: () => undefined,
          returnFocus: () => null,
        }),
      );
    });
    const dialog = document.querySelector("[data-skeleton-overlay]")!;
    expect(dialog.querySelector('[data-skeleton-block="body"]')).toBeNull();
    expect(dialog.querySelector("[data-skeleton-attention]")?.textContent).toMatch(/needs attention/i);
    expect(dialog.querySelector("[data-skeleton-check]")).toBeTruthy();
    expect(dialog.querySelector("[data-skeleton-title]")?.textContent).toContain("introduction with thesis");
  });
});
