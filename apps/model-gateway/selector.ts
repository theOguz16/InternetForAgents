export interface Measurement { model: string; digest: string; ms: number; success: number; coverage: number }

export function selectModel(rows: Measurement[], priority = 'balanced', name?: string) {
  if (!['fast','balanced','quality'].includes(priority)) throw Error('invalid_model_priority');
  const candidates = rows.filter(r => r.success > 0 && r.ms > 0 && (!name || name === r.model));
  if (!candidates.length) throw Error('model_unavailable: npm run benchmark:summary');
  const fastest = Math.min(...candidates.map(r => r.ms));
  const score = (r: Measurement) => {
    if (priority === 'fast') return fastest / r.ms;
    if (priority === 'quality') return r.coverage;
    return (r.coverage + fastest / r.ms) / 2;
  };
  return candidates.sort((a,b) => b.success - a.success || score(b) - score(a) || a.ms - b.ms)[0]!;
}
