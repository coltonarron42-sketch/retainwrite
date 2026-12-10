const DOC_ID_RE = /^\/document\/d\/([a-zA-Z0-9_-]+)/;

export function parseGoogleDocId(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.hostname !== "docs.google.com") return null;
    const match = url.pathname.match(DOC_ID_RE);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

export function googleDocTextExportUrl(docId: string): string {
  return `https://docs.google.com/document/d/${docId}/export?format=txt`;
}

export function isGoogleDocsHost(hostname: string): boolean {
  return hostname === "docs.google.com";
}