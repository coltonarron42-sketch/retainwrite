import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { findAiCheckerBannedPhrase } from "@/lib/ai-checker/banned-phrases";
import { aiCheckerFaqPageJsonLd } from "@/lib/ai-checker/faq-json-ld";
import {
  extractDocxText,
  extractPdfTextClient,
  joinPdfLinesPreservingParagraphs,
} from "@/lib/ai-checker/draft-extract";
import { fetchGoogleDocExport, GoogleDocFetchRedirectError } from "@/lib/ai-checker/google-docs-fetch";
import { AI_CHECKER_FAQ } from "@/lib/ai-checker/faq";
import { googleDocTextExportUrl, parseGoogleDocId } from "@/lib/ai-checker/google-docs";
import {
  AI_CHECKER_MAX_CHARS,
  AI_CHECKER_MIN_WORDS,
  validateAiCheckerDraft,
  validateAiCheckerRubric,
} from "@/lib/ai-checker/limits";
import { validateAiCheckerSubmitBody } from "@/lib/ai-checker/submit-schema";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : /\.(tsx?|md)$/.test(entry) ? [full] : [];
  });
}

const sampleDraft = `${"word ".repeat(120)}`.trim();

beforeAll(async () => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(
    path.join(process.cwd(), "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"),
  ).href;
});

describe("AI checker PR1 limits", () => {
  it("accepts drafts within word and character bounds", () => {
    expect(validateAiCheckerDraft(sampleDraft).ok).toBe(true);
    expect(validateAiCheckerRubric("Grade on thesis and evidence.").ok).toBe(true);
    expect(validateAiCheckerRubric("").ok).toBe(false);
  });

  it("rejects drafts that are too short, too long, or over the character cap", () => {
    expect(validateAiCheckerDraft("too short").ok).toBe(false);
    expect(validateAiCheckerDraft("w ".repeat(AI_CHECKER_MIN_WORDS - 1)).ok).toBe(false);
    expect(validateAiCheckerDraft("word ".repeat(4_001)).ok).toBe(false);
    expect(validateAiCheckerDraft("x".repeat(AI_CHECKER_MAX_CHARS + 1)).ok).toBe(false);
    expect(validateAiCheckerRubric("   ").ok).toBe(false);
  });

  it("validates submit bodies the same way on the server", () => {
    const ok = validateAiCheckerSubmitBody({ draftText: sampleDraft, rubricText: "Rubric body" });
    expect(ok.ok).toBe(true);
    const short = validateAiCheckerSubmitBody({ draftText: "hi", rubricText: "Rubric" });
    expect(short.ok).toBe(false);
    const noRubric = validateAiCheckerSubmitBody({ draftText: sampleDraft, rubricText: "" });
    expect(noRubric.ok).toBe(true);
  });
});

describe("AI checker PR1 extraction", () => {
  it("keeps paragraph breaks in docx text", async () => {
    const { strToU8, zipSync } = await import("fflate");
    const xml =
      '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      "<w:body><w:p><w:r><w:t>First paragraph.</w:t></w:r></w:p>" +
      "<w:p><w:r><w:t>Second paragraph.</w:t></w:r></w:p></w:body></w:document>";
    const bytes = zipSync({ "word/document.xml": strToU8(xml) });
    const text = await extractDocxText(bytes);
    expect(text).toContain("First paragraph.");
    expect(text).toContain("Second paragraph.");
    expect(text).toMatch(/First paragraph\.\n+Second paragraph\./);
  });

  it("inserts blank lines between PDF paragraphs when the vertical gap is large", () => {
    const text = joinPdfLinesPreservingParagraphs([
      { text: "First paragraph line.", y: 200, lineHeight: 12 },
      { text: "Same paragraph, next line.", y: 188, lineHeight: 12 },
      { text: "Second paragraph.", y: 140, lineHeight: 12 },
    ]);
    expect(text).toMatch(/First paragraph line\.\nSame paragraph, next line\.\n\nSecond paragraph\./);
  });

  it("keeps line-oriented pdf text from the browser extractor", async () => {
    const fixture = readFileSync("tests/fixtures/pau-grade-hand-graded/sample-red-ink.pdf");
    const text = await extractPdfTextClient(new Uint8Array(fixture));
    expect(text.length).toBeGreaterThan(40);
    expect(text).toMatch(/\n/);
  });
});

describe("AI checker Google Docs URL rules", () => {
  it("accepts docs.google.com document links only", () => {
    const id = "abc123XYZ";
    expect(parseGoogleDocId(`https://docs.google.com/document/d/${id}/edit?usp=sharing`)).toBe(id);
    expect(parseGoogleDocId(`https://drive.google.com/file/d/${id}/view`)).toBeNull();
    expect(googleDocTextExportUrl(id)).toBe(`https://docs.google.com/document/d/${id}/export?format=txt`);
  });

  it("rejects export redirects to hosts outside Google Docs", async () => {
    const fetchMock = vi.fn(async () =>
      Response.redirect("https://evil.example/steal", 302),
    );
    await expect(
      fetchGoogleDocExport(
        new URL("https://docs.google.com/document/d/abc123/export?format=txt"),
        { headers: { Accept: "text/plain" } },
        fetchMock,
      ),
    ).rejects.toBeInstanceOf(GoogleDocFetchRedirectError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/^https:\/\/docs\.google\.com\//),
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("fetch route returns clear errors for bad hosts and sharing", async () => {
    const { POST } = await import("@/app/api/ai-checker/fetch-google-doc/route");
    const bad = await POST(
      new Request("http://localhost/api/ai-checker/fetch-google-doc", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: "https://example.com/doc" }),
      }),
    );
    expect(bad.status).toBe(400);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 403 })),
    );
    const blocked = await POST(
      new Request("http://localhost/api/ai-checker/fetch-google-doc", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          url: "https://docs.google.com/document/d/abc123/edit",
        }),
      }),
    );
    expect(blocked.status).toBe(400);
    const body = (await blocked.json()) as { error?: string };
    expect(body.error).toMatch(/link can view/i);
    vi.unstubAllGlobals();
  });

  it("fetch route rejects redirects to an outside host", async () => {
    const { POST } = await import("@/app/api/ai-checker/fetch-google-doc/route");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.redirect("https://evil.example/steal", 302)),
    );
    const res = await POST(
      new Request("http://localhost/api/ai-checker/fetch-google-doc", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          url: "https://docs.google.com/document/d/abc123/edit",
        }),
      }),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toMatch(/can't use/i);
    vi.unstubAllGlobals();
  });
});

describe("AI checker submit stub", () => {
  it("returns 501 after validation without touching papers", async () => {
    const { POST } = await import("@/app/api/ai-checker/submit/route");
    const res = await POST(
      new Request("http://localhost/api/ai-checker/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ draftText: sampleDraft, rubricText: "Thesis, evidence, mechanics." }),
      }),
    );
    expect(res.status).toBe(501);
    const routeSource = readFileSync("app/api/ai-checker/submit/route.ts", "utf8");
    expect(routeSource).not.toContain("pau-grade");
    expect(routeSource).not.toContain("ensureUserPaper");
  });
});

describe("AI checker marketing guardrails", () => {
  it("ships FAQ 7 with in-memory-only privacy wording", () => {
    const q7 = AI_CHECKER_FAQ[6];
    expect(q7.question).toMatch(/draft I paste/i);
    expect(q7.answer).toMatch(/analyze your draft in memory/i);
    expect(q7.answer).toMatch(/we don't keep the quoted lines on our servers/i);
    expect(q7.answer).not.toMatch(/30[- ]day/i);
  });

  it("keeps 30-day link copy off the ai-checker page sources", () => {
    const roots = ["components/ai-checker", "lib/ai-checker", "app/(marketing)/ai-checker", "app/api/ai-checker"];
    const hits: string[] = [];
    for (const root of roots) {
      for (const file of walk(root)) {
        const text = readFileSync(file, "utf8");
        if (/30[- ]days?/i.test(text)) hits.push(file);
      }
    }
    expect(hits).toEqual([]);
  });

  it("avoids banned detector-evasion phrases in checker sources", () => {
    const roots = ["components/ai-checker", "lib/ai-checker", "app/(marketing)/ai-checker", "app/api/ai-checker"];
    const hits: string[] = [];
    for (const root of roots) {
      for (const file of walk(root)) {
        const text = readFileSync(file, "utf8");
        const phrase = findAiCheckerBannedPhrase(text);
        if (phrase) hits.push(`${file}: ${phrase}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("uses the discard-file helper copy verbatim", () => {
    const landing = readFileSync("components/ai-checker/ai-checker-landing.tsx", "utf8");
    expect(landing).toContain("We read the text, then discard the file.");
  });

  it("FAQ explains estimated Pau grade instead of no grade (#356)", () => {
    const q2 = AI_CHECKER_FAQ[1];
    expect(q2?.answer).toMatch(/estimated Professor Pau's Grade/i);
    expect(q2?.answer).toMatch(/general writing goals/i);
    expect(q2?.answer).toMatch(/estimated, not official/i);
    expect(q2?.answer).toContain("Add your rubric for a far better grade");
    const jsonLd = JSON.stringify(aiCheckerFaqPageJsonLd());
    expect(jsonLd).toMatch(/estimated Professor Pau's Grade/i);
    expect(jsonLd).not.toMatch(/does not give a pass or fail grade/i);
    const roots = [
      "components/ai-checker",
      "lib/ai-checker/faq.ts",
      "lib/ai-checker/faq-json-ld.ts",
      "app/(marketing)/ai-checker",
    ];
    const banned = [/does not give a pass or fail grade/i, /\bgives no grade\b/i, /\bdoes not give a grade\b/i];
    const hits: string[] = [];
    for (const root of roots) {
      const files = root.endsWith(".ts") ? [root] : walk(root);
      for (const file of files) {
        const text = readFileSync(file, "utf8");
        for (const pattern of banned) {
          if (pattern.test(text)) hits.push(`${file}: ${pattern}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("does not promote the Pau grade upsell lines reserved for PR 3", () => {
    const landing = readFileSync("components/ai-checker/ai-checker-landing.tsx", "utf8");
    expect(landing).not.toMatch(/Want an estimated grade before you turn it in/i);
    expect(landing).not.toMatch(/Get Professor Pau's Grade/i);
    expect(landing).not.toMatch(/Opens in your free RetainWrite account/i);
  });
});