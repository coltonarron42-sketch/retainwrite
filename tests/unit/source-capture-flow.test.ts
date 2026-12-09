import { describe, expect, it } from "vitest";
import {
  messageHasSourceCue,
  readingsFromSourcesMessage,
  readingsMentionedInStudentText,
  splitSourceChunks,
} from "@/lib/stage1/source-capture";

describe("Stage 1 source capture", () => {
  it("splits Thoreau and King on one line joined by and", () => {
    const line =
      'Civil Disobedience by Henry David Thoreau, 1849, https://www.gutenberg.org/ebooks/71 and Letter from Birmingham Jail by Martin Luther King Jr., 1963, https://www.africa.upenn.edu/Articles_Gen/mlk_ltr.htm';
    const chunks = splitSourceChunks(line);
    expect(chunks.length).toBe(2);
    const rows = readingsFromSourcesMessage(line);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.title).toMatch(/Civil Disobedience/i);
    expect(rows[1]?.title).toMatch(/Birmingham/i);
    expect(rows[1]?.author).toMatch(/King/i);
    expect(rows[1]?.url).toMatch(/africa\.upenn\.edu/);
  });

  it("does not parse Thoreau/King protest chat as readings", () => {
    expect(
      readingsMentionedInStudentText("I want to write about how Thoreau and King inspired later protests."),
    ).toEqual([]);
    expect(messageHasSourceCue("Looks good, the topic is fine and I think I can start writing now.")).toBe(false);
  });

  it("parses King author without parenthetical year in saved author", () => {
    const line = 'Letter from Birmingham Jail by Martin Luther King Jr. (1963), https://example.com/mlk';
    const rows = readingsFromSourcesMessage(line);
    expect(rows[0]?.author).toBe("Martin Luther King Jr.");
    expect(rows[0]?.year).toBe("1963");
  });

  it("never uses a sources lead-in as the reading title", () => {
    const text =
      "I read these sources: https://pmc.ncbi.nlm.nih.gov/articles/PMC123/ and one more thing.";
    const rows = readingsFromSourcesMessage(text);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.url).toMatch(/PMC123/);
    expect(rows[0]?.title ?? "").not.toMatch(/I read these sources/i);
  });

  it("parses conversational readings are quoted by author (year) list", () => {
    const text =
      'The readings are "Civil Disobedience" by Henry David Thoreau (1849) and "Letter from Birmingham Jail" by Martin Luther King Jr. (1963).';
    const rows = readingsFromSourcesMessage(text);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.author).toMatch(/Thoreau/);
    expect(rows[0]?.year).toBe("1849");
    expect(rows[1]?.year).toBe("1963");
  });
});