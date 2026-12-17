import { profiles, type SpecialistHandler } from "../../packages/shared/contracts.js";
import { tokenize, englishStopWords, turkishStopWords } from "../../packages/shared/text.js";

// Birden fazla cümlede geçen sözcükleri içeren cümleyi seç. Eşitlikte ilkini koru.
export function summarize(text: string): string {
  const sentences = Array.from(new Intl.Segmenter("tr", { granularity: "sentence" }).segment(text),
    part => part.segment.trim()).filter(Boolean);
  const counts = new Map<string, number>();
  const terms = sentences.map(sentence => {
    const words = new Set(tokenize(sentence.toLocaleLowerCase("tr"))
      .filter(word => !turkishStopWords.has(word) && !englishStopWords.has(word)));
    for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
    return words;
  });
  let best = sentences[0] ?? text;
  let highest = 0;
  terms.forEach((words, i) => {
    let score = 0;
    for (const word of words) score += (counts.get(word) ?? 1) - 1;
    if (score > highest) {
      highest = score;
      best = sentences[i];
    }
  });
  const chars = Array.from(best);
  return chars.length > 2000 ? chars.slice(0, 1999).join("") + "…" : best;
}

export const handler: SpecialistHandler = {
  mode: "deterministic",
  async execute(input) {
    return { profile: profiles.summary, mode: "deterministic", output: { summary: summarize(input.text) } };
  },
};
