import { profiles, type SpecialistHandler } from "../../packages/shared/contracts.js";
import { generateText } from "../../packages/shared/model-client.js";

export function localSummary(): SpecialistHandler {
  if (!process.env.MODEL_GATEWAY_TOKEN) throw Error("model_gateway_token_required");
  return {
    mode: "model",
    async execute({ text }) {
      const prompt = "Summarize the following in one concise Turkish sentence using only facts from the text. Output only the Turkish sentence.\n" + text;
      const { text: summary, ...metrics } = await generateText(prompt, process.env.SUMMARY_MODEL);
      return { profile: profiles.summary, mode: "model", output: { summary, ...metrics } };
    },
  };
}
