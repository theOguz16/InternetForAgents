export type Input = string | Record<string,string | number | boolean>;
export type Result = Record<string, Record<string, unknown>>;
export interface Job<T = Result> {
  id: string;
  revision: number;
  status: 'running' | 'completed' | 'unknown' | 'failed' | 'partial';
  result?: T;
}
export interface Options { signal?: AbortSignal; idempotencyKey?: string }
export class IfaError extends Error {
  constructor(message: string, status: number, job?: Partial<Job>);
  status: number;
  job?: Partial<Job>;
}
export class IfaClient {
  constructor(options?: { apiKey?: string; baseUrl?: string });
  run<T = Result>(name: string, input: Input, options?: Options): Promise<T>;
  stream<T = Result>(name: string, input: Input, options?: Options): AsyncGenerator<Job<T>>;
  events<T = Result>(jobId: string, options?: Pick<Options, 'signal'>): AsyncGenerator<Job<T>>;
}
