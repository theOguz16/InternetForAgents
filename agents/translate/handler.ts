import { profiles, type SpecialistHandler } from "../../packages/shared/contracts.js";
import { generateText } from "../../packages/shared/model-client.js";

export const handler: SpecialistHandler = {
  mode: "model",
  async execute({ text }) {
    const prompt = "Translate the following English passage into Turkish. Preserve all facts, names, numbers and tense. Return only the translation, without commentary or quotation marks.\n\n" + text;
    const output = await generateText(prompt, process.env.TRANSLATE_MODEL);
    return { profile: profiles.translate, mode: "model", output };
  },
};
