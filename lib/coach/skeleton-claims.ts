/**
 * Grounds Pau's claims about what the student already wrote (P2 #440 follow-up).
 * A sentence like "You already gave the essay title and full name in an earlier line"
 * is kept only when the Skeleton or the student's own messages really contain it.
 * Deterministic, no model calls. // SOP: coaching only, never generate submission text
 */
import type { SharedPaperDocument } from "@/lib/papers/shared-document";
import { splitSentences } from "@/lib/text/sentences";

const CLAIM_VERB =
  /\b(?:you(?:'ve| have)?(?: already)? (?:gave|given|wrote|written|named|said|included|mentioned|put|noted|covered)|your (?:earlier|previous|last|first) (?:line|sentence)|(?:an|the) earlier (?:line|sentence)|your draft (?:already )?(?:has|includes|covers|names|gives))\b/i;

const GENERIC = new Set(
  "that this with from they their what have your will about just then than into more some like need still make makes want also been were when them there which would could should those these here only very much such even after before because already earlier line lines sentence sentences draft section paragraph perfectly right next gave given wrote written named said included mentioned noted covered has includes covers names gives".split(" "),
);

const stem = (w: string) => w.replace(/[^a-z0-9]/g, "").slice(0, 5);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .split(/[^a-z0-9']+/)
    .map((w) => w.replace(/'s$/, "").replace(/'/g, ""))
    .filter((w) => w.length >= 4 && !GENERIC.has(w));
}

export function groundSkeletonClaims(input: {
  paras: string[];
  doc: SharedPaperDocument | null | undefined;
  studentTexts: string[];
}): string[] {
  const known = new Set<string>();
  const add = (t: string) => {
    for (const w of words(t)) known.add(stem(w));
  };
  for (const t of input.studentTexts) add(t);
  for (const sec of input.doc?.sections ?? []) {
    for (const s of sec.sentences) add(s.text);
    for (const n of sec.notes) if (!n.addressed) add(n.text);
  }

  const out: string[] = [];
  for (const para of input.paras) {
    const kept = splitSentences(para).filter((sentence) => {
      const at = sentence.search(CLAIM_VERB);
      const m = at < 0 ? null : CLAIM_VERB.exec(sentence);
      if (!m) return true;
      const tail = sentence.slice(at + m[0].length).split(/,\s*so\b|;|—|\bso (?:this|that|it|the)\b/i)[0] ?? "";
      const claimed = [...new Set(words(tail))];
      if (claimed.length < 2) return true;
      const supported = claimed.filter((w) => known.has(stem(w))).length;
      return supported / claimed.length >= 0.6;
    });
    if (kept.length) out.push(kept.join(" "));
  }
  return out;
}
