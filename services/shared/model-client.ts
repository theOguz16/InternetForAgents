// İki uzman aynı HTTP sözleşmesini kullanır. İstemi ve modeli uzman belirler.
export async function generateText(prompt: string, model?: string) {
  const token = process.env.MODEL_GATEWAY_TOKEN;
  if (!token) throw Error("model_gateway_token_required");
  const response = await fetch("http://127.0.0.1:4300/v1/generate", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(55000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, model: model?.trim() || undefined }),
  });
  if (!response.ok) throw Error("gateway_failed");
  const reply = await response.json();
  if (reply.mode !== "model" || typeof reply.text !== "string" || !reply.text.trim() || !reply.model?.name ||
      ![reply.timing?.totalMs, reply.timing?.queueMs, reply.timing?.executionMs].every(Number.isFinite)) {
    throw Error("invalid_gateway_reply");
  }
  return {
    text: reply.text.trim(), model: reply.model.name, selection: reply.selection,
    queueMs: Math.round(reply.timing.queueMs), executionMs: Math.round(reply.timing.executionMs),
    durationMs: Math.round(reply.timing.totalMs),
  };
}
