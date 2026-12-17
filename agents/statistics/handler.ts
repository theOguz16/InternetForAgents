import { profiles, type SpecialistHandler } from "../../packages/shared/contracts.js";

const words = new Intl.Segmenter("tr", { granularity: "word" });
const sentences = new Intl.Segmenter("tr", { granularity: "sentence" });
const characters = new Intl.Segmenter("tr", { granularity: "grapheme" });

export const handler: SpecialistHandler = {
  mode: "deterministic",
  async execute({ text }) {
    // Birleşik emojileri tek karakter sayarız. Boşluklar da sayıya dahildir.
    const output = {
      words: Array.from(words.segment(text)).filter(part => part.isWordLike).length,
      sentences: Array.from(sentences.segment(text)).filter(part => /[\p{L}\p{N}]/u.test(part.segment)).length,
      characters: Array.from(characters.segment(text)).length,
    };
    return { profile: profiles.statistics, mode: "deterministic", output };
  },
};
