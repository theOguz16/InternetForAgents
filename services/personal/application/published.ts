import { compileWorkflow } from "./workflow-executor.js";
import { parseWorkflow } from "./workflow-definition.js";
import { profiles, validInput, type Specialist } from "../../shared/contracts.js";
import type { Child } from "../orchestrator.js";

// Bu adaptör yalnız mevcut metin uzmanlarının v1 sözleşmelerini çalıştırır.
const capabilities = new Map(Object.keys(profiles).map(skill => ["ifa-demo/" + skill, skill as Specialist]));

export function preparePublished(definition: unknown) {
  const plan = parseWorkflow(definition);
  if (!plan.ok) return;
  const children: Child[] = [];
  for (const step of plan.workflow.steps) {
    const skill = capabilities.get(step.capability.id);
    const source = step.input.text;
    if (!skill || step.capability.version !== "1.0.0" || !source || Object.keys(step.input).length !== 1 ||
        (source.source === "input" && source.pointer !== "/text")) return;
    children.push({ agentId:step.agentId, stepId: step.id, skill, state: "waiting" });
  }
  const execute = compileWorkflow(plan.workflow);
  return {
    children,
    async start(text: string, run: (c: Child, text: string, signal: AbortSignal) => Promise<void>) {
      const results = await execute({text}, async (step, input, signal) => {
        const child = children.find(c => c.stepId === step.id)!;
        const profile = profiles[child.skill];
        if (typeof input.text !== "string" || !validInput(profile,{profile,text:input.text})) throw Error("invalid_step_input");
        await run(child,input.text,signal);
        if (child.state !== "completed" || !child.output) throw Error("step_failed");
        return child.output.output;
      });
      for (const child of children) {
        const outcome = results.get(child.stepId!)!;
        if (outcome.state === "skipped") {
          child.state = "skipped";
          child.error = "dependency_failed";
        } else if (outcome.state === "failed" && child.state !== "failed" && child.state !== "unknown") {
          child.state = "failed";
          child.error = "step_failed";
          delete child.output;
        }
      }
    },
  };
}
