import { modelClient } from '../../apps/model-gateway/grpc.js';
let client: ReturnType<typeof modelClient> | undefined;
export async function generateText(prompt: string, model?: string) {
  const token = process.env.MODEL_GATEWAY_TOKEN;
  if (!token) throw Error("model_gateway_token_required");
  client ??= modelClient(Number(process.env.MODEL_GRPC_PORT ?? 4301));
  const reply = await client.generate(prompt,token,model?.trim() || undefined);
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
