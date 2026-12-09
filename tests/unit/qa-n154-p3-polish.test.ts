import { describe, expect, it } from "vitest";
import { sourceDisplayTitle } from "@/lib/intake/source-check-label";
import { dedupeFlowFlags } from "@/lib/flow-checks/progress";
import type { FlowFlag, LocatedSentence } from "@/lib/flow-checks/types";
import { genericUploadFilenameStem, titleFromGenericSourceUpload } from "@/lib/stage1/generic-source-upload-title";

describe("QA n=154 generic upload display title", () => {
  it("keeps filename stem casing and uses documentTitle when the saved title is filename-only", () => {
    expect(genericUploadFilenameStem("Qa149_long.pdf")).toBe("Qa149 long");
    const stored = titleFromGenericSourceUpload(
      new File(["x"], "qa149_long.pdf", { type: "application/pdf" }),
      { ok: true, kind: "pdf", text: "body", method: "pdf_text" },
    );
    expect(stored).toBe("qa149 long");
    expect(sourceDisplayTitle({ title: stored })).toBe("qa149 long");
    expect(sourceDisplayTitle({ title: "qa149_long" })).toBe("qa149 long");
    expect(
      sourceDisplayTitle({
        title: "qa149 long",
        uploadFileName: "qa149_long.pdf",
        uploadDocumentTitle: "Placebo Ethics in Psychiatric Research",
      }),
    ).toBe("Placebo Ethics in Psychiatric Research");
  });
});

describe("QA n=154 flow opinion flag dedupe", () => {
  it("keeps one flag per type per sentence text at render dedupe", () => {
    const sentence = "I personally think schools should start later, but I never tie that back to my thesis.";
    const opinion =
      "Personal opinion offered without tying it back to the assignment focus or thesis.";
    const sentences: LocatedSentence[] = [
      {
        globalIndex: 0,
        sectionKey: "body1",
        sectionTitle: "Body",
        sectionKind: "body",
        sentenceIndex: 0,
        text: sentence,
      },
      {
        globalIndex: 1,
        sectionKey: "body1",
        sectionTitle: "Body",
        sectionKind: "body",
        sentenceIndex: 1,
        text: sentence,
      },
    ];
    const duped: FlowFlag[] = [
      {
        id: "thesis_support:body1:0:0",
        type: "thesis_support",
        sectionKey: "body1",
        sentenceIndex: 0,
        reason: opinion,
      },
      {
        id: "thesis_support:body1:1:1",
        type: "thesis_support",
        sectionKey: "body1",
        sentenceIndex: 1,
        reason: opinion,
      },
      {
        id: "thesis_support:body1:0:dup",
        type: "thesis_support",
        sectionKey: "body1",
        sentenceIndex: 0,
        reason: `${opinion} `,
      },
    ];
    const out = dedupeFlowFlags(duped, sentences);
    expect(out.filter((f) => f.type === "thesis_support")).toHaveLength(1);
  });
});