import type { StepTrace, CallTrace } from "../../packages/shared/step-trace.js";
import { invokeAgent } from "./integration/a2a-client.js";
import { discoverAgents, type Candidate } from "./integration/discovery.js";
import type { ProviderCircuit } from "./provider-circuit.js";
import { profiles, type Specialist, type SpecialistResult } from "../../packages/shared/contracts.js";

// Ana agentın oluşturduğu alt görevlerin durumu ve çıktısı.
export interface Child {
  dependsOn?: string[];
  trace?: StepTrace;
  llmPolicy?: "auto"|"never"|"always";
  agentId?: string;
  stepId?: string;
  required?: boolean;
  skill: Specialist | "composite" | "dynamic";
  capability?: {id:string;version:string};
  state: "waiting" | "skipped" | "discovering" | "working" | "completed" | "failed" | "unknown";
  selectedAgent?: { id: string; name: string };
  selectionReason?: string;
  remoteTaskId?: string;
  output?: SpecialistResult;
  error?: string;
}
// Alt görevleri çalıştırmak için kayıt defteri ile iletişim kurar ve uygun sağlayıcıyı seçer. Seçilen sağlayıcıya göre görev gönderir ve çıktıyı toplar.
export async function runChild(child: Child, text: string | Record<string,unknown>, registryUrl: string, allowed: Set<string>, signal: AbortSignal, changed: () => void, owner?: string, publishedAt?: string, circuit?: ProviderCircuit) {
  let submitted = false;
  const currentState = () => child.state;
  try {
    //Dinamik agent keşfi: Kayıt defterinden uygun sağlayıcıları alır ve izinli olanlar arasından seçim yapar. (Loose coupling)
    if (child.skill === "composite") throw Error("invalid_provider");
    const profile = child.skill==="dynamic" ? child.capability!.id : profiles[child.skill];
    const version = child.capability?.version ?? "1.0.0";
    const trace: StepTrace = { soap: { status: "running", startedAt: Date.now() }, attempts: [] };
    child.trace = trace;
    child.state = "discovering";
    changed();
    const start = performance.now();
    let agents: Candidate[];
    try {
      agents = await discoverAgents(registryUrl, profile, signal, owner, publishedAt);
      trace.soap.status = "completed";
    } catch (error) {
      trace.soap.status = "failed";
      throw error;
    } finally {
      trace.soap.endedAt = Date.now();
      trace.soap.ms = Math.round(performance.now() - start);
    }
    // Aday sağlayıcıları filtreler ve kimlik sırasına göre ilkini seçer. (Deterministic selection)
    const candidates = agents.filter(candidate => {
      try {
        const endpoint = new URL(candidate.endpoint);
        if (child.agentId && candidate.id !== child.agentId) return false;
        if (candidate.visibility === "deprecated" && !candidate.mine && !publishedAt) return false;
        if (candidate.visibility === "private" && !candidate.mine) return false;
        return typeof candidate.id === "string" && typeof candidate.name === "string" && candidate.manifest.capabilities.some(c=>c.id===profile && c.version===version)
          && allowed.has(endpoint.origin) && endpoint.pathname === "/a2a" && !endpoint.username && !endpoint.password && !endpoint.search && !endpoint.hash;
      } catch { return false; }
    }).sort((a, b) => Number(a.visibility === "deprecated") - Number(b.visibility === "deprecated") || a.id.localeCompare(b.id)); // Kimlik sırasına göre sıralama, seçimde deterministiklik sağlar.
    trace.soap.candidates = candidates.length;
    if (!candidates.length) throw new Error("no_provider");
    let skipped = false;
    const attempt = async (selected: Candidate, previous?: Candidate) => {
      child.selectedAgent = { id: selected.id, name: selected.name };
      child.selectionReason = child.agentId ? "Bu adım belirli bir sağlayıcıya sabitlendi." : "Uyumlu sağlayıcılar arasında aktif olanlara öncelik verildi.";
      if (selected.visibility === "deprecated" && selected.privateAt)
        child.selectionReason += " Özel erişime geçiş tarihi " + new Date(selected.privateAt).toISOString();
      if (previous) child.selectionReason = previous.name + " ile görev tamamlanamadı. Aynı profildeki " + selected.name + " seçildi.";
      if (skipped) child.selectionReason += " Geçici olarak devre dışı olan sağlayıcı atlandı.";
      child.state = "working"; changed();

      const call: CallTrace & {agent:string} = {agent:selected.name, status:"running"};
      const input = typeof text === "string" ? (child.skill === "weather" ? {city:text} : {text}) : text;
      let started: number | undefined;
      try {
        return await invokeAgent(selected, profile, input, child, signal, changed, sent => {
          submitted = sent;
          if (sent) {
            call.startedAt = Date.now();
            trace.attempts.push(call);
            changed();
            started = performance.now();
          }
        });
      } finally {
        if (started !== undefined) {
          call.endedAt = Date.now();
          call.ms = Math.round(performance.now() - started);
          const state = currentState();
          call.status = state === "completed" || state === "failed" ? state : "unknown";
        }
      }
    };

    let previous: Candidate | undefined;
    for (const candidate of candidates) {
      if (previous && (candidate.id === previous.id ||
          new URL(candidate.endpoint).origin === new URL(previous.endpoint).origin)) continue;
      signal.throwIfAborted();
      const finish = child.agentId ? undefined : circuit?.acquire(JSON.stringify([candidate.id,profile,version]));
      if (!child.agentId && circuit && !finish) {
        skipped = true;
        continue;
      }
      submitted = false;
      delete child.remoteTaskId;
      delete child.error;
      let retry = false;
      try {
        retry = await attempt(candidate,previous);
      } finally {
        finish?.(retry ? "failure" : currentState() === "completed" ? "success" : "unknown");
      }
      if (!retry || previous || child.agentId || signal.aborted) return;
      previous = candidate;
    }
    if (!previous) throw Error("providers_unavailable");
  } catch (error) {
    child.state = submitted ? "unknown" : "failed";
    child.error = signal.aborted ? "deadline_exceeded" : !submitted && error instanceof Error && ["llm_unavailable","invalid_step_input","no_provider", "providers_unavailable", "discovery_failed", "invalid_registry_response"].includes(error.message) ? error.message : submitted ? "execution_unknown" : "discovery_failed";
  } finally { changed(); }
}
