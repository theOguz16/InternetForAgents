import {validWeather} from "../../../packages/shared/invocation.js";
import type { Parameter } from "../domain/workflow.js";
import {agentText,checkPayload,type Payload} from "../domain/parameters.js";
import { compileWorkflow } from "./workflow-executor.js";
import { parseWorkflow } from "./workflow-definition.js";
import { profiles, validInput, type Specialist } from "../../../packages/shared/contracts.js";
import type { Child } from "../orchestrator.js";

// Yerleşik v1 adımlarının metin eşlemelerini koru. Diğer sürümler doğrudan alanları alır.
const capabilities = new Map(Object.keys(profiles).map(skill => [profiles[skill as Specialist] as string, skill as Specialist]));

type Lookup = (id:string, version:string) => Record<string,unknown> | undefined;
type Run = (child:Child, text:string | Record<string,unknown>, signal:AbortSignal) => Promise<void>;
export function workflowStatus(children: Child[]) {
  const required = children.filter(c => c.required !== false);
  const mandatory = required.filter(c => c.state !== "completed");
  if (mandatory.length) return mandatory.some(c=>c.state==="unknown") ? "unknown" : "failed";
  if (children.some(c=>c.state==="completed")) return "completed";
  return children.some(c=>c.state==="unknown") ? "unknown" : "failed";
}

interface Plan {
  optionalOutputs: Set<string>;
  children:Child[];
  fields?:Record<string,string[]>;
  parameters?:Parameter[];
  aliases:Record<string,Record<string,string>>;
  validate(input:unknown):string|undefined;
  start(text:string|Payload, run:Run, parent?:AbortSignal):Promise<void>;
}

// Her çağrı kendi durumunu taşır. Kardeş dallar aynı sürümü paylaşabilir.
export function preparePublished(definition: unknown, lookup?: Lookup, path:string[] = [], budget={left:64}): Plan | undefined {
  const plan = parseWorkflow(definition);
  if (!plan.ok || path.length > 8 || (budget.left -= plan.workflow.steps.length) < 0) return;
  const parameters=plan.workflow.parameters;
  const mappings=new Map<string,string[]>();
  const aliases=Object.fromEntries(plan.workflow.steps.map(s=>[s.id,s.aliases??{}]));
  const nested = new Map<string,Plan>();
  const children: Child[] = [];
  const optionalByStep = new Map<string,Set<string>>();
  for (const step of plan.workflow.steps) {
    const skill = step.capability.version==="1.0.0" ? capabilities.get(step.capability.id) : undefined;
    const source = step.input.text;
    if(parameters && Object.values(step.input).every(m=>m.source==="input")){
      mappings.set(step.id,Object.keys(step.input));
    } else if (!source || Object.keys(step.input).length !== 1 ||
        (source.source === "input" && source.pointer !== "/text")) return;
    if (step.llmPolicy && (skill || step.capability.id.startsWith("workflow/"))) return;
    if (step.capability.id.startsWith("workflow/")) {
      const id = step.capability.id.slice(9);
      if (step.agentId || path.includes(id)) return;
      const row = lookup?.(id,step.capability.version);
      if (!row) return;
      const def = JSON.parse(String(row.definition_json));
      const sub = preparePublished(def,lookup,[...path,id],budget);
      const keys = Object.values(sub?.fields ?? {}).flat();
      if (!sub || sub.parameters || !keys.length || new Set(keys).size !== keys.length ||
          !step.outputs.length || step.outputs.some(key=>!keys.includes(key))) return;
      optionalByStep.set(step.id,sub.optionalOutputs);
      nested.set(step.id,sub);
      children.push({required:step.required,stepId:step.id,skill:"composite",state:"waiting",
        selectedAgent:{id,name:def.title+" v"+step.capability.version}});
      continue;
    }
    if (!skill) {
      children.push({required:step.required,agentId:step.agentId,stepId:step.id,skill:"dynamic",llmPolicy:step.llmPolicy,capability:step.capability,state:"waiting"});
      continue;
    }
    children.push({ required:step.required, agentId:step.agentId, stepId: step.id, skill, state: "waiting" });
  }
  plan.workflow.steps.forEach((step,index) => {
    const source = step.input.text;
    if (source?.source === "step") children[index].dependsOn = [source.step];
  });
  // Once a version opts into explicit exports, unspecified steps stay internal.
  const fields = plan.workflow.steps.some(step => step.exports !== undefined)
    ? Object.fromEntries(plan.workflow.steps.map(step => [step.id, step.exports ?? []]))
    : undefined;
  const optionalOutputs = new Set<string>();
  for (const step of plan.workflow.steps) {
    const source = step.input.text;
    if (step.required && source?.source === "step" && optionalByStep.get(source.step)?.has(source.pointer)) return;
    for (const key of step.exports ?? []) {
      if (!step.required || optionalByStep.get(step.id)?.has(key)) optionalOutputs.add(key);
    }
  }
  const execute = compileWorkflow(plan.workflow);
  return {
    children, fields, optionalOutputs, parameters, aliases,
    validate(input) {
      if(!parameters) return;
      const issue=checkPayload(parameters,input);
      if(issue) return issue;
      for(const [id,names] of mappings){
        const child=children.find(c=>c.stepId===id);
        if(child?.skill==="dynamic") continue;
        if(child?.skill==="weather" && names.includes("city")) {
          const fields=Object.fromEntries(names.filter(n=>Object.hasOwn(input as Payload,n)).map(n=>[n,(input as Payload)[n]]));
          if (!Object.keys(fields).length && !child.required) continue;
          if (!validWeather(fields)) return "invalid_step_input:"+id;
          continue;
        }
        const text=agentText(input as Payload,names);
        if(!text && !children.find(c=>c.stepId===id)?.required) continue;
        if(!text.trim() || [...text].length>8000) return "invalid_step_input:"+id;
      }
    },
    async start(text, run, parent) {
      const results = await execute(typeof text==="string"?{text}:text, async (step, values, signal) => {
        const names=mappings.get(step.id);
        const structured=children.find(c=>c.stepId===step.id)?.skill==="dynamic" || (step.capability.id===profiles.weather && names?.includes("city"));
        const input=names && !structured?{text:agentText(values as Payload,names)}:values;
        const child = children.find(c => c.stepId === step.id)!;
        if(names && !step.required && (structured ? !Object.keys(values).length : !input.text)) {
          child.state="skipped";
          child.error="missing_optional_input";
          throw Error("missing_optional_input");
        }
        if (parent) signal = AbortSignal.any([signal,parent]);
        signal.throwIfAborted();
        if (child.skill === "composite") {
          if (typeof input.text !== "string") throw Error("invalid_step_input");
          const sub = nested.get(step.id)!;
          child.state = "working";
          await sub.start(input.text,run,signal);
          signal.throwIfAborted();
          const status = workflowStatus(sub.children);
          if (status !== "completed") {
            if (status === "unknown") child.state = "unknown";
            throw Error("nested_step_failed");
          }
          const output:Record<string,unknown> = Object.create(null);
          for (const part of sub.children) {
            if (part.state !== "completed") continue;
            const data = part.output?.output as Record<string,unknown>;
            for (const pointer of sub.fields![part.stepId!]) {
              if (!step.outputs.includes(pointer)) continue;
              const key = pointer.slice(1);
              if (!data || !Object.hasOwn(data,key)) {
                if (sub.optionalOutputs.has(pointer)) continue;
                throw Error("missing_export");
              }
              output[key] = data[key];
            }
          }
          const mode = sub.children.some(c=>c.output?.mode==="fixture") ? "fixture" :
            sub.children.some(c=>c.output?.mode==="model") ? "model" : "deterministic";
          child.output = {profile:step.capability.id,mode,output};
          child.state = "completed";
          return output;
        }
        if (child.skill==="dynamic" || structured) {
          await run(child,values,signal);
        } else {
          if (!validInput(profiles[child.skill],input)) throw Error("invalid_step_input");
          await run(child,input.text,signal);
        }
        if (child.state !== "completed" || !child.output) throw Error("step_failed");
        return child.output.output;
      });
      for (const child of children) {
        const outcome = results.get(child.stepId!)!;
        if (outcome.state === "skipped") {
          child.state = "skipped";
          child.error = "dependency_failed";
        } else if (outcome.state === "failed" && child.state !== "skipped" && child.state !== "failed" && child.state !== "unknown") {
          child.state = "failed";
          child.error = "step_failed";
          delete child.output;
        }
      }
    },
  };
}
