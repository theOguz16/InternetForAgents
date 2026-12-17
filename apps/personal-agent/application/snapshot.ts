import type { Job } from "../store.js";

// API anahtarına yalnız izin verilen alanlar gider. Ara olaylarda sonuç yoktur.
export function snapshot(job: Job, external: boolean) {
  if (!external || !job.exportedFields) return job;
  const progress = { id: job.id, revision: job.revision, status: job.status };
  if (job.status === "running") return progress;
  const result: Record<string, Record<string, unknown>> = Object.create(null);
  for (const child of job.children) {
    const id = child.stepId;
    const data = child.output?.output;
    if (!id || child.state !== "completed" || !data || typeof data !== "object") continue;
    const fields: string[] = job.exportedFields[id] ?? [];
    for (const field of fields) {
      const key = field.slice(1);
      if (!Object.hasOwn(data,key)) continue;
      (result[id] ??= Object.create(null))[job.aliases?.[id]?.[field]??key] = (data as Record<string,unknown>)[key];
    }
  }
  return { ...progress, result };
}
