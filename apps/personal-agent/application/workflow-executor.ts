import { pointerSegments, type WorkflowStep } from "../domain/workflow.js";
import { parseWorkflow } from "./workflow-definition.js";

type Outcome = { state: "completed"; output: unknown } | { state: "skipped" | "failed" };
type Invoke = (step: WorkflowStep, input: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>;

function read(value: unknown, pointer: string): unknown {
  for (const key of pointerSegments(pointer)!) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) throw Error("missing_input");
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

export function compileWorkflow(definition: unknown) {
  const plan = parseWorkflow(structuredClone(definition));
  if (!plan.ok) throw Error("invalid_workflow", { cause: plan.errors });
  const parameters = plan.workflow.parameters;
  const ordered = plan.order.map(id => plan.workflow.steps.find(step => step.id === id)!);

  return async function execute(input: unknown, invoke: Invoke) {
    const tasks = new Map<string, Promise<Outcome>>();
    async function start(step: WorkflowStep): Promise<Outcome> {
      const mappings = Object.entries(step.input);
      // Her adım yalnızca kendi girdilerini üreten görevleri bekler.
      const sources = await Promise.all(mappings.map(([, ref]) =>
        ref.source === "step" ? tasks.get(ref.step)! : undefined));
      if (sources.some(source => source && source.state !== "completed")) return { state: "skipped" };
      try {
        const values = Object.fromEntries(mappings.map(([key, ref], i) => {
          const source = sources[i];
          if(ref.source==="input" && parameters && input && !Object.hasOwn(input,key)) return [];
          return [key, read(source?.state === "completed" ? source.output : input, ref.pointer)];
        }).filter(pair=>pair.length));
        const signal = AbortSignal.timeout(step.budget.timeoutMs);
        const output = await invoke(step, values, signal);
        signal.throwIfAborted();
        if (Buffer.byteLength(JSON.stringify(output)) > step.budget.maxOutputBytes) return { state: "failed" };
        return { state: "completed", output };
      } catch {
        return { state: "failed" };
      }
    }
    // Burada await olsaydı bağımsız dallar da birbirini beklerdi.
    for (const step of ordered) tasks.set(step.id, start(step));
    return new Map(await Promise.all(ordered.map(async step => [step.id, await tasks.get(step.id)!] as const)));
  };
}
