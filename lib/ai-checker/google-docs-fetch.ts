const MAX_REDIRECT_HOPS = 4;

export function isAllowedGoogleDocFetchHost(hostname: string): boolean {
  return hostname === "docs.google.com" || hostname.endsWith(".googleusercontent.com");
}

export class GoogleDocFetchRedirectError extends Error {
  constructor(
    message = "Google Docs redirected to a site we can't use. Share the doc as 'Anyone with the link can view' and try again.",
  ) {
    super(message);
    this.name = "GoogleDocFetchRedirectError";
  }
}

function assertAllowedFetchUrl(url: URL): void {
  if (url.protocol !== "https:") {
    throw new GoogleDocFetchRedirectError("Only HTTPS Google Docs URLs are allowed.");
  }
  if (!isAllowedGoogleDocFetchHost(url.hostname)) {
    throw new GoogleDocFetchRedirectError();
  }
}

/** Follow a limited redirect chain; only docs.google.com and *.googleusercontent.com are allowed. */
export async function fetchGoogleDocExport(
  initialUrl: URL,
  init: RequestInit = {},
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  let url = initialUrl;
  assertAllowedFetchUrl(url);
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const response = await fetchImpl(url.toString(), { ...init, redirect: "manual" });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new GoogleDocFetchRedirectError("Google Docs sent an invalid redirect.");
      }
      url = new URL(location, url);
      assertAllowedFetchUrl(url);
      continue;
    }
    return response;
  }
  throw new GoogleDocFetchRedirectError("Google Docs redirected too many times. Check the link and try again.");
}