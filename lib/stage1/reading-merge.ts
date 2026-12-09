import type { ProvidedReading } from "@/lib/assignment/schema";

function normTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim().toLowerCase().replace(/[^\w\s]/g, "");
}

function titlesOverlap(a: string, b: string): boolean {
  const na = normTitle(a);
  const nb = normTitle(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 8 && nb.includes(na)) return true;
  if (nb.length >= 8 && na.includes(nb)) return true;
  return false;
}

function mergeOne(existing: ProvidedReading, incoming: ProvidedReading): ProvidedReading {
  const title = (incoming.title?.trim() || existing.title?.trim() || "").replace(/\s+/g, " ").trim();
  const urls = [
    existing.url,
    incoming.url,
    ...(existing.extraUrls ?? []),
    ...(incoming.extraUrls ?? []),
  ].filter((u): u is string => Boolean(u?.trim()));
  const uniqueUrls = [...new Set(urls.map((u) => u.trim()))];
  return {
    ...existing,
    ...incoming,
    title: title || existing.title || incoming.title || "Untitled source",
    author: incoming.author?.trim() || existing.author?.trim() || undefined,
    year: incoming.year?.trim() || existing.year?.trim() || undefined,
    url: uniqueUrls[0],
    extraUrls: uniqueUrls.slice(1),
    notes: incoming.notes?.trim() || existing.notes?.trim() || undefined,
    origin: incoming.origin ?? existing.origin ?? "manual",
  };
}

/** Merge structured sources into the card list without duplicate titles. */
export function mergeProvidedReadings(list: ProvidedReading[], incoming: ProvidedReading[]): ProvidedReading[] {
  const out = [...list];
  for (const row of incoming) {
    if (!row.title?.trim() && !row.url) continue;
    const idx = out.findIndex((ex) => titlesOverlap(ex.title ?? "", row.title ?? "") || (row.url && ex.url === row.url));
    if (idx >= 0) out[idx] = mergeOne(out[idx]!, row);
    else out.push(row);
  }
  return out;
}