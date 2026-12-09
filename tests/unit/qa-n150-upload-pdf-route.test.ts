import { describe, expect, it, vi } from "vitest";
import { intakeSourceCheckCacheKey } from "@/lib/intake/source-check-types";
import { sourceTextCacheKey } from "@/lib/flow-checks/source-text";
import { sourceTextStorageKeyForUrl } from "@/lib/intake/source-text-storage";

const PAPER_ID = "2d4db14a-58a3-4bb3-a286-31cf8832c2c3";
const USER_ID = "user-n150";
const LINK = "https://pubmed.ncbi.nlm.nih.gov/11387859/";
const LA_VAQUE_TITLE = "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki.";
const UPLOAD_TEXT = "Uploaded full text from student PDF with enough words to coach.";
const PRIOR_ABSTRACT = `Abstract placeholder for La Vaque. ${"Ethics and placebo controls. ".repeat(110)}`;

vi.mock("server-only", () => ({}));
const extractPdfTextServer = vi.hoisted(() =>
  vi.fn(async () => "Uploaded full text from student PDF with enough words to coach."),
);
vi.mock("@/lib/papers/pdf-extract-server", () => ({ extractPdfTextServer }));
vi.mock("@/lib/demo/session-server", () => ({ getDemoSession: async () => null }));
vi.mock("@/lib/env", async (orig) => ({ ...(await orig<typeof import("@/lib/env")>()), hasSupabaseConfig: () => true }));

const upsertRows = vi.hoisted(() => [] as Record<string, unknown>[]);

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: USER_ID } }, error: null }),
    },
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: async () => ({
          data: [
            {
              field_key: sourceTextCacheKey(PAPER_ID),
              draft_text: JSON.stringify({ [LA_VAQUE_TITLE]: PRIOR_ABSTRACT }),
            },
          ],
          error: null,
        }),
        maybeSingle: async () => {
          if (table === "papers") return { data: { id: PAPER_ID }, error: null };
          if (table === "assignments") {
            return {
              data: {
                requirements: {
                  providedReadings: { value: [{ title: LA_VAQUE_TITLE, url: LINK, origin: "manual" }] },
                },
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        update: () => chain,
        upsert: async (rows: Record<string, unknown> | Record<string, unknown>[]) => {
          const list = Array.isArray(rows) ? rows : [rows];
          upsertRows.push(...list);
          return { error: null };
        },
      };
      return chain;
    },
  }),
}));

describe("QA n=150 upload_pdf route persistence", () => {
  it("upserts readable_full intake checks and url-keyed source text", async () => {
    upsertRows.length = 0;
    extractPdfTextServer.mockClear();
    const { POST } = await import("@/app/api/papers/[paperId]/assignment/readings/route");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html><title>Fixture Article Title</title></html>", { status: 200 })),
    );
    const pdfBase64 = Buffer.from("%PDF-1.4 fake content padding for schema minimum length").toString("base64");
    const req = new Request("http://x", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "upload_pdf", url: LINK, pdfBase64 }),
    });
    const res = await POST(req, { params: Promise.resolve({ paperId: PAPER_ID }) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { check?: { status: string; via: string } };
    expect(body.check?.status).toBe("readable_full");
    expect(body.check?.via).toBe("upload");

    const checkUpsert = upsertRows.find((row) => row.field_key === intakeSourceCheckCacheKey(PAPER_ID));
    const textUpsert = upsertRows.find((row) => row.field_key === sourceTextCacheKey(PAPER_ID));
    expect(checkUpsert).toBeTruthy();
    expect(textUpsert).toBeTruthy();

    const checks = JSON.parse(String(checkUpsert!.draft_text)) as { byUrl: Record<string, { status: string; via: string }> };
    const urlKey = Object.keys(checks.byUrl).find((u) => u.includes("11387859"));
    expect(urlKey).toBeTruthy();
    expect(checks.byUrl[urlKey!]?.status).toBe("readable_full");
    expect(checks.byUrl[urlKey!]?.via).toBe("upload");

    const sourceTexts = JSON.parse(String(textUpsert!.draft_text)) as Record<string, string>;
    const urlStorageKey = sourceTextStorageKeyForUrl(LINK);
    expect(sourceTexts[urlStorageKey]).toBe(UPLOAD_TEXT);
    expect(sourceTexts[LA_VAQUE_TITLE]).toBe(UPLOAD_TEXT);
    expect(sourceTexts[LA_VAQUE_TITLE]).not.toBe(PRIOR_ABSTRACT);
    expect(sourceTexts[LA_VAQUE_TITLE].length).toBeLessThan(200);
    vi.unstubAllGlobals();
  });
});

describe("QA n=150 generic PDF naming", () => {
  it("rejects untitled and Microsoft Word metadata titles", async () => {
    const { isJunkPdfDocumentTitle, titleFromGenericSourceUpload } = await import(
      "@/lib/stage1/generic-source-upload-title"
    );
    expect(isJunkPdfDocumentTitle("untitled")).toBe(true);
    expect(isJunkPdfDocumentTitle("Microsoft Word - My Draft")).toBe(true);
    const title = titleFromGenericSourceUpload(
      new File(["x"], "helsinki-ethics.pdf", { type: "application/pdf" }),
      { ok: true, kind: "pdf", text: "body", method: "pdf_text", documentTitle: "untitled" },
    );
    expect(title).toBe("helsinki-ethics");
    expect(title.toLowerCase()).not.toBe("untitled");
  });
});