import { selectModel, type Measurement } from '../selector.js';
import { type ModelBackend, type ModelRequest, ModelError, checkRequest } from '../port.js';
import { ModelQueue } from '../queue.js';
import { OllamaBackend } from '../ollama.js';

type GatewayRequest = ModelRequest & { model?: string };
function gatewayRequest(body: unknown, allowed?: ReadonlySet<string>): GatewayRequest {
  if (!allowed || !body || typeof body !== 'object' || !('model' in body)) return checkRequest(body);
  const { model, ...rest } = body;
  if (typeof model !== 'string' || !allowed.has(model)) throw new ModelError('invalid_request');
  return { ...checkRequest(rest), model };
}
export interface GatewayOptions { capacity?:number; timeoutMs?:number; allowed?:ReadonlySet<string> }

export function modelService(backend:ModelBackend, options:GatewayOptions) {
  const queue = new ModelQueue(backend, options.capacity ?? 8, options.timeoutMs ?? 90000);
  return {
    generate: (body:unknown, signal:AbortSignal) => queue.submit(gatewayRequest(body,options.allowed),signal),
    status: () => queue.status(),
  };
}

export function measuredBackend(rows: Measurement[], priority = 'balanced', pinned?: string) {
  const usable = rows.filter(r => r.success > 0 && r.ms > 0);
  const fallback = selectModel(usable, priority, pinned);
  const allowed = new Set(usable.map(r => r.model));
  const candidates = usable.map(({ model, ms, success, coverage }) => ({ model, ms, success, coverage }));
  const backend: ModelBackend = {
    cancellationCertain: false,
    async generate(input: GatewayRequest, signal) {
      const row = input.model ? usable.find(r => r.model === input.model) : fallback;
      if (!row) throw new ModelError('invalid_request');
      const adapter = new OllamaBackend({
        origin: 'http://127.0.0.1:11434', model: row.model, digest: row.digest,
        context: 8192, maxTokens: 192, seed: 42,
      });
      const reply = await adapter.generate(input, signal);
      const policy = input.model ? 'agent' : pinned ? 'gateway' : priority;
      return { ...reply, selection: { policy, candidates } };
    },
  };
  return { backend, allowed, model: fallback.model };
}
