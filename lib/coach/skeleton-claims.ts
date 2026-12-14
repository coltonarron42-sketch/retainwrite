/**
 * Grounds Pau's claims about what the student already wrote (P2 #440 follow-up).
 * A sentence like "You already gave the essay title and full name in an earlier line"
 * is kept only when the Skeleton or the student's own messages really contain it.
 * Deterministic, no model calls. // SOP: coaching only, never generate submission text
 */
import { GROUNDING } from "@/lib/coach/prose-gate.config";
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

/**
 * The "I don't have your copy, so here's the general idea:" label belongs on claims about a reading we
 * lack. When the line is built from the assignment, the paper context and the student's own words, the
 * label is noise (QA n=234), so it is dropped. A claim that nothing known supports keeps it.
 */
export function dropGroundedReadingLabel(paras: string[], knownText: string): string[] {
  const known = new Set(words(knownText).map(stem));
  return paras.map((para) => {
    if (!para.startsWith(GROUNDING.prefix)) return para;
    const rest = para.slice(GROUNDING.prefix.length).trim();
    const claimed = [...new Set(words(rest))];
    if (claimed.length < 4) return para;
    const supported = claimed.filter((w) => known.has(stem(w))).length;
    return supported / claimed.length >= 0.5 ? rest : para;
  });
}

const EARLIER_LINE =
  /\b(?:my|the|that|our)\s+(?:earlier|previous|last|first)\s+(?:lines?|sentences?|points?|ideas?|notes?|paragraphs?)\b|\b(?:earlier|before|previously)\b[^.?!]{0,40}\bi\s+(?:said|wrote|mentioned|noted|told you|gave)\b|\bi\s+(?:already\s+)?(?:said|wrote|mentioned|noted|told you)\s+(?:earlier|before)\b/i;

/**
 * A student who points at "my earlier line about X" when no such line exists gets a gentle, plain correction
 * instead of agreement (P2 #440). Checks the Skeleton and the student's earlier messages.
 */
export function missingEarlierLine(input: {
  message: string;
  doc: SharedPaperDocument | null | undefined;
  priorStudentTexts: string[];
}): string[] | null {
  if (!EARLIER_LINE.test(input.message)) return null;
  const topic = /\b(?:about|regarding|covering)\s+([^.?!,;]{3,80})/i.exec(input.message)?.[1]?.trim();
  if (!topic) return null;
  const claimed = [...new Set(words(topic))];
  if (!claimed.length) return null;
  // The line exists only when ONE earlier line or message holds the topic's words. Words scattered
  // across different lines ("schools" here, "statistics" there) do not make a funding-statistics line
  // (QA after #448: Pau said "Yes, you can build on your funding-statistics line").
  const lines: string[] = [...input.priorStudentTexts];
  for (const sec of input.doc?.sections ?? []) {
    lines.push(sec.prose, ...sec.sentences.map((s) => s.text), ...sec.notes.map((n) => n.text));
  }
  const need = claimed.length === 1 ? 1 : Math.max(2, Math.ceil(claimed.length * 0.6));
  const found = lines.some((line) => {
    const have = new Set(words(line).map(stem));
    return claimed.filter((w) => have.has(stem(w))).length >= need;
  });
  if (found) return null;
  const shown = topic.split(/\s+/).slice(0, 8).join(" ");
  return [
    `I don't see an earlier line about ${shown} in your Skeleton or in what you've told me so far, and that's okay.`,
    "Want to tell me that idea now, in your own words?",
  ];
}
