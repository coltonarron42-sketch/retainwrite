/**
 * Lets Pau's words stream to the chat while a copy check still guards them (P466). Text is sent sentence by
 * sentence, and a sentence is sent only after the whole text up to it passes `allows`. A sentence that fails
 * is never sent: the rest is held until the final reply has been checked (`flush`) or her answer is redone
 * (`reset`). So the chat only ever shows words that passed the same check the final reply has to pass.
 * // SOP: coaching only, never generate submission text
 */

const CLOSERS = new Set(['"', "'", "\u201d", "\u2019", ")", "]"]);

/** Where each finished sentence or line ends in the text, in order. */
function sentenceEnds(text: string): number[] {
  const ends: number[] = [];
  for (let pos = 0; pos < text.length; pos += 1) {
    const ch = text[pos]!;
    if (ch === "\n") {
      ends.push(pos + 1);
    } else if (/\s/.test(ch)) {
      let back = pos - 1;
      while (back >= 0 && CLOSERS.has(text[back]!)) back -= 1;
      if (back >= 0 && ".!?".includes(text[back]!)) ends.push(pos + 1);
    }
  }
  return ends;
}

export function createStreamGate(o: {
  send: (text: string) => void;
  sendReset: () => void;
  allows: (textSoFar: string) => boolean;
}) {
  let text = "";
  let sent = 0;
  let held = false;
  return {
    push(piece: string) {
      text += piece;
      if (held) return;
      for (const end of sentenceEnds(text)) {
        if (end <= sent) continue;
        if (!o.allows(text.slice(0, end))) {
          held = true;
          return;
        }
        o.send(text.slice(sent, end));
        sent = end;
      }
    },
    /** The final reply passed its checks: send whatever has not gone out yet. */
    flush() {
      if (text.length > sent) o.send(text.slice(sent));
      sent = text.length;
      held = false;
    },
    /** Pau is answering again: clear what the chat shows (only if something went out) and start over. */
    reset() {
      if (sent > 0) o.sendReset();
      text = "";
      sent = 0;
      held = false;
    },
  };
}
