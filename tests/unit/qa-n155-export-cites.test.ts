import { describe, expect, it } from "vitest";
import { apaPublicationFromReadingNotes, bibliographyExportParts } from "@/lib/flow-checks/assignment-bibliography";
import { inTextCitationForReading } from "@/lib/flow-checks/citation-claims";
import { applyReadingsToSections, bibliographyLine } from "@/lib/flow-checks/formatting";
import { apaAuthorLabel, apaReferenceLead, parseAuthorNameParts } from "@/lib/flow-checks/reading-details";
import { readingsFromSourcesMessage } from "@/lib/stage1/source-capture";

const cadeskyTitle = "Are Placebo-Controlled Studies Ethical in Psychiatric Research?";

describe("QA n=155 Cadesky export citations", () => {
  it("uses family name for inverted and capture-style author strings", () => {
    expect(parseAuthorNameParts("Cadesky, E.")).toEqual({ family: "Cadesky", given: "E." });
    expect(parseAuthorNameParts("Cadesky E.")).toEqual({ family: "Cadesky", given: "E." });
    expect(apaAuthorLabel("Cadesky E.")).toBe("Cadesky");
    expect(apaReferenceLead("Cadesky, E.")).toBe("Cadesky, E.");
    expect(inTextCitationForReading({ title: cadeskyTitle, author: "Cadesky E.", year: "2001" }, "APA 7")).toBe(
      "(Cadesky, 2001)",
    );
    const line = bibliographyLine(
      { title: cadeskyTitle, author: "Cadesky E.", year: "2001", url: "https://mjm.mcgill.ca/article/view/764" },
      "APA 7",
      { forExport: true },
    );
    expect(line.line).toMatch(/Cadesky, E\. \(2001\)\./);
    expect(line.line).toMatch(/Psychiatric Research\?/);
    expect(line.line).not.toMatch(/E, C\./);
    expect(line.line).not.toMatch(/\(E, 2001\)/);
  });

  it("adds journal from saved notes when present and never invents one", () => {
    const withNotes = {
      title: cadeskyTitle,
      author: "Eric Cadesky",
      year: "2001",
      notes:
        "Cadesky, E. (2001). Are placebo-controlled studies ethical in psychiatric research? McGill Journal of Medicine, 6, 56-60. https://mjm.mcgill.ca/article/view/764",
      url: "https://mjm.mcgill.ca/article/view/764",
    };
    expect(apaPublicationFromReadingNotes(withNotes)).toBe("McGill Journal of Medicine, 6, 56-60.");
    const parts = bibliographyExportParts(withNotes, "");
    expect(parts.publication).toBe("McGill Journal of Medicine, 6, 56-60.");
    const bare = bibliographyExportParts(
      { title: cadeskyTitle, author: "Eric Cadesky", year: "2001" },
      "",
    );
    expect(bare.publication).toBeNull();
  });
});

describe("QA n=155 source dropdown on formatting result", () => {
  it("omits per-sentence dropdown when every citation was auto-resolved (not a #319/#320 regression)", () => {
    const rows = readingsFromSourcesMessage(
      'I read "Are Placebo-Controlled Studies Ethical in Psychiatric Research?" by Eric Cadesky, 2001, https://mjm.mcgill.ca/article/view/764',
    );
    const reading = {
      title: rows[0]!.title!,
      author: rows[0]!.author ?? "Eric Cadesky",
      year: rows[0]!.year ?? "2001",
      url: rows[0]!.url,
    };
    const body =
      "Cadesky also says that informed consent is how a patient's autonomy gets respected. Cadesky argues that placebo arms can still yield valuable information for patients.";
    const { uncertain, inserted } = applyReadingsToSections({
      sections: [{ key: "body1", title: "Body", status: "confirmed" }],
      drafts: { body1: body },
      readings: [reading],
      citationStyle: "APA 7",
    });
    expect(inserted).toHaveLength(2);
    expect(uncertain).toHaveLength(0);
  });
});