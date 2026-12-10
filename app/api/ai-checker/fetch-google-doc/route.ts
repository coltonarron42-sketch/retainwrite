import { NextResponse } from "next/server";
import { z } from "zod";
import { fetchGoogleDocExport, GoogleDocFetchRedirectError } from "@/lib/ai-checker/google-docs-fetch";
import { googleDocTextExportUrl, parseGoogleDocId } from "@/lib/ai-checker/google-docs";

export const runtime = "nodejs";

const bodySchema = z.object({
  url: z.string().min(1).max(2_000),
});

export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Paste a Google Docs link." }, { status: 400 });
  }
  const docId = parseGoogleDocId(parsed.data.url);
  if (!docId) {
    return NextResponse.json(
      {
        error:
          "Use a Google Docs link from docs.google.com (anyone with the link can view). Other sites are not supported here.",
      },
      { status: 400 },
    );
  }
  let exportUrl: URL;
  try {
    exportUrl = new URL(googleDocTextExportUrl(docId));
  } catch {
    return NextResponse.json({ error: "That link doesn't look like a Google Doc." }, { status: 400 });
  }
  if (exportUrl.hostname !== "docs.google.com") {
    return NextResponse.json({ error: "Only docs.google.com export URLs are allowed." }, { status: 400 });
  }
  let response: Response;
  try {
    response = await fetchGoogleDocExport(exportUrl, {
      headers: { Accept: "text/plain,*/*" },
    });
  } catch (err) {
    if (err instanceof GoogleDocFetchRedirectError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "We couldn't reach Google Docs. Check the link and try again." },
      { status: 502 },
    );
  }
  if (response.status === 404 || response.status === 403) {
    return NextResponse.json(
      {
        error:
          "We couldn't open that doc. Share it as 'Anyone with the link can view,' then paste the same link again.",
      },
      { status: 400 },
    );
  }
  if (!response.ok) {
    return NextResponse.json(
      { error: "Google Docs didn't return the document text. Check sharing and try again." },
      { status: 400 },
    );
  }
  const text = (await response.text()).trim();
  if (!text) {
    return NextResponse.json({ error: "That Google Doc looks empty." }, { status: 400 });
  }
  return NextResponse.json({ ok: true, text });
}