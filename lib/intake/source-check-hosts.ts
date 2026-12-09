// SOP: coaching only, never generate submission text

/** Hosts whose HTML is usually abstract/metadata only — never treat a direct fetch as full text. */
export function isAbstractOnlyHostUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
    if (host === "pubmed.ncbi.nlm.nih.gov") return true;
    if (host === "doi.org" || host === "dx.doi.org") return true;
    return false;
  } catch {
    return false;
  }
}