import { randomUUID } from 'node:crypto';

export class IfaError extends Error {
  constructor(message, status, job) {
    super(message);
    this.name = 'IfaError';
    this.status = status;
    this.job = job;
  }
}

async function check(response) {
  if (response.ok) return;
  const body = await response.json().catch(() => ({}));
  throw new IfaError(body.error ?? body.status ?? 'http_error', response.status, body.id ? body : undefined);
}

export class IfaClient {
  #key;
  #origin;

  constructor({ apiKey = process.env.IFA_API_KEY, baseUrl = process.env.IFA_BASE_URL ?? 'http://127.0.0.1:4002' } = {}) {
    if (!apiKey) throw new Error('IFA_API_KEY required');
    const url = new URL(baseUrl);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
        url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Invalid API origin');
    this.#origin = url.origin;
    this.#key = apiKey;
  }

  async #start(name, text, options, asyncMode) {
    if (!/^[a-z][a-z0-9-]{0,47}$/.test(name)) throw new Error('Invalid service name');
    const response = await fetch(this.#origin + '/v1/services/' + name, {
      method: 'POST', redirect: 'error', signal: options.signal,
      headers: {
        Authorization: 'Bearer ' + this.#key, 'Content-Type': 'application/json',
        'Idempotency-Key': options.idempotencyKey ?? randomUUID(),
        ...(asyncMode && { Prefer: 'respond-async' })
      },
      body: JSON.stringify(typeof text === 'string' ? { text } : text)
    });
    await check(response);
    return response.json();
  }

  async *events(jobId, { signal } = {}) {
    if (!/^[a-f0-9-]{36}$/.test(jobId)) throw new Error('Invalid job id');
    const response = await fetch(this.#origin + '/v1/jobs/' + jobId + '/events', {
      headers: { Authorization: 'Bearer ' + this.#key, Accept: 'text/event-stream' },
      signal, redirect: 'error'
    });
    await check(response);
    let buffer = '';
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      const frames = (buffer + chunk).split(/\r?\n\r?\n/);
      buffer = frames.pop();
      for (const frame of frames) {
        const line = frame.split('\n').find(s => s.startsWith('data:'));
        if (!line) continue;
        const job = JSON.parse(line.slice(5));
        yield job;
        if (job.status !== 'running') return;
      }
    }
    throw new IfaError('stream_interrupted', 0, { id: jobId });
  }

  async *stream(name, text, options = {}) {
    const { jobId } = await this.#start(name, text, options, true);
    yield* this.events(jobId, options);
  }

  async run(name, text, options = {}) {
    let job = await this.#start(name, text, options, false);
    if (job.jobId) {
      for await (const event of this.events(job.jobId, options)) job = event;
    }
    if (job.status !== 'completed') throw new IfaError(job.status, 502, job);
    return job.result;
  }
}
