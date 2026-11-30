// SOP: coaching only, never generate submission text.

/** Code-built search links for a lead (Articles, News, Videos). Never invented by the model. */

export type LeadSearchLinks = {
  articles: string;
  news: string;
  videos: string;
  query: string;
};

export function leadSearchQuery(input: { name: string; concept?: string | null; extra?: string | null }): string {
  const parts = [input.name, input.concept, input.extra]
    .map((p) => (p ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const words: string[] = [];
  for (const part of parts) {
    for (const w of part.split(" ")) {
      const key = w.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      words.push(w);
      if (words.length >= 12) break;
    }
    if (words.length >= 12) break;
  }
  return words.join(" ");
}

export function leadSearchLinks(query: string): LeadSearchLinks {
  const q = query.replace(/\s+/g, " ").trim();
  const enc = encodeURIComponent(q);
  return {
    query: q,
    articles: `https://www.google.com/search?q=${enc}`,
    news: `https://www.google.com/search?q=${enc}&tbm=nws`,
    videos: `https://www.youtube.com/results?search_query=${enc}`,
  };
}
