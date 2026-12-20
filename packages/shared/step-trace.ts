export interface CallTrace {
  status: "running" | "completed" | "failed" | "unknown";
  startedAt?: number;
  endedAt?: number;
  ms?: number;
}

export interface StepTrace {
  soap: CallTrace & { candidates?: number };
  attempts: (CallTrace & { agent: string })[];
  grpc?: CallTrace;
  grpcReported?: boolean;
}
