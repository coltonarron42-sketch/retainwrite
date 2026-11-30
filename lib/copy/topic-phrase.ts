/**
 * Splicing the student's topic into our sentences. Topics come in three forms:
 * a noun phrase ("Later school start times"), a clause ("How social media has
 * changed…") and a real question ("Should high schools start later?").
 */

const AUXILIARY_START =
  /^(should|shall|is|are|was|were|do|does|did|can|could|will|would|has|have|had|may|might|must)\b/i;
const CLAUSE_START = /^(how|why|what|whether|when|where|which|who|whose|to what extent|if)\b/i;
/** Lowercased mid-sentence; "The" and "A" stay capitalized only at the start. */
const LOWER_MID = /^(whether|how|why|what|when|where|which|who|whose|to what extent|if|the|a|an)\b/i;

export function cleanTopic(text: string | null | undefined): string {
  let t = (text ?? "").replace(/\s+/g, " ").trim();
  // QA 6:03 AM: "arguing which leadership style…, using one real leader as your example"
  // is an instruction, not a topic: "which leadership style…" ("writing about arguing which…").
  const bare = t.replace(/^(?:arguing|argue|explaining|explain|analy[sz]ing|discussing|describing|exploring|examining|evaluating|writing about|reflecting on)\s+(?=(?:which|what|how|why|whether|who|when|where|if|to what extent)\b)/i, "");
  if (bare !== t) t = bare.replace(/,\s*(?:using|with|citing|drawing on|based on|and use|supported by)\b.*$/i, "");
  return t.replace(/[\s.!,;:]+$/, "");
}

/** "Should high schools…", "How has social media changed…?" */
export function isQuestionTopic(text: string | null | undefined): boolean {
  const topic = cleanTopic(text);
  if (!topic) return false;
  return topic.endsWith("?") || AUXILIARY_START.test(topic);
}

/** "How social media has changed…" (no inversion, no "?"). */
export function isClauseTopic(text: string | null | undefined): boolean {
  const topic = cleanTopic(text);
  return Boolean(topic) && !isQuestionTopic(topic) && CLAUSE_START.test(topic);
}

/** The topic as a stand-alone question: capitalized, one "?" at the end. */
export function asQuestion(text: string | null | undefined): string {
  const topic = cleanTopic(text).replace(/[\s?]+$/, "");
  if (!topic) return "";
  return `${topic.charAt(0).toUpperCase()}${topic.slice(1)}?`;
}

const DERIVED_TITLE_SMALL = new Set(["a", "an", "the", "and", "or", "of", "in", "on", "at", "to", "for", "with", "from"]);
const DERIVED_LEAD_VERB =
  /^(?:arguing|argue|argues|explaining|explain|explains|analy[sz]ing|analy[sz]e|discussing|discuss|describing|describe|exploring|explore|examining|examine|evaluating|evaluate|writing about|reflecting on|showing|show|shows)\s+/i;

/** A title taken from the assignment, not one the student typed. Title case, without a lead-in verb. */
export function derivedPaperTitle(text: string | null | undefined): string {
  let t = (text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  let next = t.replace(DERIVED_LEAD_VERB, "");
  while (next && next !== t) {
    t = next;
    next = t.replace(DERIVED_LEAD_VERB, "");
  }
  t = t.replace(/[\s.!,;:]+$/, "");
  if (!t) return "";
  return t
    .split(/\s+/)
    .map((word, index) => {
      if (/^[A-Z]{2,}$/.test(word)) return word;
      if (index > 0 && DERIVED_TITLE_SMALL.has(word.toLowerCase())) return word.toLowerCase();
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

/** The topic as a heading: capitalized, keeps a question mark only for questions. */
export function asHeading(text: string | null | undefined): string {
  if (isQuestionTopic(text)) return asQuestion(text);
  const topic = cleanTopic(text).replace(/[\s?.]+$/, "");
  // "whether high schools should start later" is a question, not a title
  // fragment: "Should high schools start later?" (QA 2:31 #4).
  const w = topic.match(/^whether\s+(?:or not\s+)?(.+?)\s+(should|can|could|would|will|must|do|does|did|is|are|was|were|has|have)\s+(.+)$/i);
  if (w) return `${w[2]!.charAt(0).toUpperCase()}${w[2]!.slice(1).toLowerCase()} ${w[1]} ${w[3]}?`;
  if (/^whether\s/i.test(topic)) return `The question of ${topic.charAt(0).toLowerCase()}${topic.slice(1)}`;
  return topic ? `${topic.charAt(0).toUpperCase()}${topic.slice(1)}` : "";
}

/** The topic inside our own sentence: no trailing "?", lead word lowercased. */
export function topicMidSentence(text: string | null | undefined): string {
  const topic = cleanTopic(text).replace(/[\s?]+$/, "");
  return LOWER_MID.test(topic) ? topic.charAt(0).toLowerCase() + topic.slice(1) : topic;
}

/** For "…about X", "…related to X": a question topic is quoted as the question. */
export function topicAsObject(text: string | null | undefined): string {
  return topicRef(text);
}

/**
 * The topic as the object of our own sentence ("…about X", "…show X in a real
 * case"). A question can't sit there ("about Should schools…?"), so it is
 * referred to as "your question" instead.
 */
export function topicRef(text: string | null | undefined): string {
  if (isQuestionTopic(text)) return "your question";
  return topicMidSentence(text);
}

/** Words to type into a search box: no leading "Should/How/Why", no "?". */
export function topicSearchTerms(text: string | null | undefined): string {
  let topic = cleanTopic(text).replace(/[\s?]+$/, "");
  topic = topic.replace(/^(to what extent|in what ways?|whether|should|shall|is|are|was|were|do|does|did|can|could|will|would|has|have|had|may|might|must|how|why|what|when|where|which|who)\s+/i, "");
  topic = topic.replace(/^(do|does|did|is|are|has|have|should|can)\s+/i, "");
  return topic ? topic.charAt(0).toLowerCase() + topic.slice(1) : "";
}
