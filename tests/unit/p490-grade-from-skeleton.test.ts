import { describe, expect, it } from "vitest";
import { gradeSourceFromSkeleton } from "@/lib/pau-grade/grade-paper-context";
import { SHARED_DOCUMENT_FIELD_KEY } from "@/lib/papers/shared-document";

const sec = (id: string, title: string, role: string, order: number, texts: string[]) => ({
  id,
  title,
  role,
  order,
  status: "open",
  prose: texts.join(" "),
  sentences: texts.map((text, i) => ({ id: `${id}-${i}`, text, order: i, sourceIdeaIds: [] })),
  notes: [],
});

const legacy = { sections: [], drafts: {}, thesis: "" };

describe("#490: Pau's Grade reads the living Skeleton", () => {
  it("grades the Skeleton's sentences when the old loop session has no sections", () => {
    const document = {
      v: 1,
      paperId: "p",
      version: 3,
      title: "School uniforms",
      sections: [
        sec("intro", "Introduction", "intro", 0, ["School uniforms should be required because they reduce bullying."]),
        sec("body-1", "Body paragraph 1", "body", 1, ["Uniforms reduce bullying because students cannot judge each other by clothes."]),
        sec("conclusion", "Conclusion", "conclusion", 2, ["For these reasons, schools should require uniforms."]),
      ],
    };
    const out = gradeSourceFromSkeleton(
      [{ field_key: SHARED_DOCUMENT_FIELD_KEY, draft_text: JSON.stringify(document) }],
      legacy,
    );
    expect(out.fromSkeleton).toBe(true);
    expect(out.sections.map((s) => s.key)).toEqual(["intro", "body-1", "conclusion"]);
    expect(out.drafts["body-1"]).toContain("cannot judge each other");
    expect(out.thesis).toBe("School uniforms should be required because they reduce bullying.");
  });

  it("keeps the old source when the Skeleton has nothing written", () => {
    const out = gradeSourceFromSkeleton([], { sections: [{ key: "a", title: "A", kind: "body", status: "confirmed" }], drafts: { a: "x" }, thesis: "t" });
    expect(out.fromSkeleton).toBe(false);
    expect(out.drafts).toEqual({ a: "x" });
  });
});
