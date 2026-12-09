import { describe, expect, it } from "vitest";
import {
  hostPathLabelForUrl,
  intakeSourceCheckDisplayLabel,
  isRejectedIntakeSourceLabel,
  pickIntakeSourceCacheTitle,
} from "@/lib/intake/source-check-label";

describe("intake source check labels", () => {
  it("rejects student lead-in and untitled placeholders", () => {
    expect(isRejectedIntakeSourceLabel("I read these sources:")).toBe(true);
    expect(isRejectedIntakeSourceLabel("Untitled source")).toBe(true);
    expect(isRejectedIntakeSourceLabel("Checking your browser")).toBe(true);
  });

  it("prefers scholarly page title, then NCBI, then host path", () => {
    const url = "https://pubmed.ncbi.nlm.nih.gov/12832241/";
    expect(
      pickIntakeSourceCacheTitle({
        url,
        pageTitle: "Checking your browser",
        ncbiTitle: "Fluoxetine and suicide risk",
      }),
    ).toBe("Fluoxetine and suicide risk");
    expect(pickIntakeSourceCacheTitle({ url, pageTitle: null, ncbiTitle: null })).toBe(
      hostPathLabelForUrl(url),
    );
    expect(hostPathLabelForUrl(url)).toBe("pubmed.ncbi.nlm.nih.gov/12832241");
  });

  it("display label never shows rejected student text", () => {
    const entry = {
      url: "https://pubmed.ncbi.nlm.nih.gov/99/",
      cacheTitle: "I read these sources:",
    };
    expect(intakeSourceCheckDisplayLabel(entry)).toBe(hostPathLabelForUrl(entry.url));
  });
});