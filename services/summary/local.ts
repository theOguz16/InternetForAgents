import { profiles, type SpecialistHandler } from "../shared/contracts.js";

export function localSummary(): SpecialistHandler {
  const model = process.env.SUMMARY_MODEL?.trim() || undefined;
  const token = process.env.MODEL_GATEWAY_TOKEN;
  if (!token) throw Error("model_gateway_token_required");
  return {
    mode: "model",
    async execute({ text }) {
      const prompt = "Summarize the following in one concise Turkish sentence using only facts from the text. Output only the Turkish sentence.\n" + text;
      const response = await fetch("http://127.0.0.1:4300/v1/generate", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(55000),
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, model }),
      });
      if (!response.ok) throw Error("gateway_failed");
      const reply = await response.json();
      if (reply.mode !== "model" || !reply.model?.name || !Number.isFinite(reply.timing?.totalMs)) throw Error("invalid_gateway_reply");
      return { profile: profiles.summary, mode: "model", output: {
        selection: reply.selection, queueMs: Math.round(reply.timing.queueMs), executionMs: Math.round(reply.timing.executionMs),
        summary: reply.text.trim(), model: reply.model.name, durationMs: Math.round(reply.timing.totalMs),
      } };
    },
  };
}
