import { describe, expect, it } from "vitest";
import { shouldOfferExportFlowCheck, hasAnySavedSectionText } from "@/lib/export/export-flow-offer";
import { hashSectionSavedText } from "@/lib/papers/section-text-hash";
import type { FlowAnalysis } from "@/lib/flow-checks/types";

const sections = [
  { key: "body1", status: "confirmed" as const },
  { key: "intro", status: "confirmed" as const },
];

function hashes(drafts: Record<string, string>) {
  return {
    body1: hashSectionSavedText(drafts.body1 ?? ""),
    intro: hashSectionSavedText(drafts.intro ?? ""),
  };
}

describe("export flow check offer (chunk 4)", () => {
  it("edit after last flow check -> offer", () => {
    const prior = hashes({ body1: "Toronto is cold.", intro: "Hi." });
    const current = hashes({ body1: "The weather in Toronto is cold in February.", intro: "Hi." });
    const analysis: FlowAnalysis = { v: 1, at: 1, flags: [], sectionHashes: prior };
    expect(
      shouldOfferExportFlowCheck({
        analysis,
        currentHashes: current,
        sections,
        drafts: { body1: "The weather in Toronto is cold in February.", intro: "Hi." },
      }),
    ).toBe(true);
  });

  it("flow check after edit (fingerprints match) -> no offer", () => {
    const text = "The weather in Toronto is cold in February.";
    const h = hashes({ body1: text, intro: "Hi." });
    const analysis: FlowAnalysis = { v: 1, at: 2, flags: [], sectionHashes: h };
    expect(
      shouldOfferExportFlowCheck({
        analysis,
        currentHashes: h,
        sections,
        drafts: { body1: text, intro: "Hi." },
      }),
    ).toBe(false);
  });

  it("grade only after edit does not clear the offer (flow analysis unchanged)", () => {
    const prior = hashes({ body1: "Old line.", intro: "Hi." });
    const current = hashes({ body1: "New line after edit.", intro: "Hi." });
    const analysis: FlowAnalysis = { v: 1, at: 100, flags: [], sectionHashes: prior };
    expect(
      shouldOfferExportFlowCheck({
        analysis,
        currentHashes: current,
        sections,
        drafts: { body1: "New line after edit.", intro: "Hi." },
      }),
    ).toBe(true);
  });

  it("no saved text -> no offer", () => {
    expect(hasAnySavedSectionText(sections, {})).toBe(false);
    expect(
      shouldOfferExportFlowCheck({
        analysis: null,
        currentHashes: hashes({ body1: "", intro: "" }),
        sections,
        drafts: {},
      }),
    ).toBe(false);
  });

  it("never flow-checked but has saved text -> offer", () => {
    expect(
      shouldOfferExportFlowCheck({
        analysis: null,
        currentHashes: hashes({ body1: "A sentence.", intro: "" }),
        sections,
        drafts: { body1: "A sentence." },
      }),
    ).toBe(true);
  });
});