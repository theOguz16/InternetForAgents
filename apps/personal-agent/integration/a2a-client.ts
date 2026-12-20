import { issueGrant } from "../../model-gateway/grant.js";
import { randomUUID } from "node:crypto";
import { AgentCard, Artifact, SendMessageRequest, TaskState } from "@a2a-js/sdk";
import { ClientFactory, JsonRpcTransportFactory } from "@a2a-js/sdk/client";
import { validResult, type SpecialistResult } from "../../../packages/shared/contracts.js";
import { binding } from "../../../packages/shared/invocation.js";
import type { Candidate } from "./discovery.js";
import type { Child } from "../orchestrator.js";

// true yalnızca başka bir sağlayıcıya güvenle geçilebildiğinde döner.
export async function invokeAgent(
  selected: Candidate, profile:string, input:Record<string,unknown>,
  child:Child, signal:AbortSignal, changed:()=>void, onSubmission:(sent:boolean)=>void
): Promise<boolean> {
  // Registry yalnızca adres buldurur. Görev verisi doğrudan seçilen uzmana gider.
  const cap = selected.manifest.capabilities.find(c=>c.id===profile && c.version===(child.capability?.version??"1.0.0"))!;
  const contract = binding(cap);
  const invocationId = randomUUID();
  const policy=child.llmPolicy??"auto";
  const secret=process.env.IFA_GRANT_KEY;
  const hybrid=cap.executionMode==="hybrid";
  const grant=hybrid && policy!=="never" && secret ? issueGrant(secret,invocationId) : undefined;
  if(hybrid && policy==="always" && !grant) throw Error("llm_unavailable");
  const data = {...(hybrid && {llm:{policy,...(grant && {grant})}}),contract:"ifa-call.v1", capability:{id:cap.id,version:cap.version}, invocationId, input};
  if (!contract.accepts(data)) throw Error("invalid_step_input");
  let connectionFailed = false;
  const guardedFetch: typeof fetch = async (input, init) => {
    const target = new URL(input instanceof Request ? input.url : String(input));
    if (target.href !== selected.endpoint) throw new Error("endpoint_not_allowed");
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (target.origin === "http://127.0.0.1:4107" && process.env.EXTRA_AGENT_TOKEN)
      headers.set("x-ifa-agent",process.env.EXTRA_AGENT_TOKEN);
    try {
      return await fetch(input, { ...init, headers, signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])]), redirect: "error" });
    } catch (error) {
      const code = (error as {cause?:{code?:string}})?.cause?.code;
      connectionFailed = !!code && ["ECONNREFUSED","ENOTFOUND","EAI_AGAIN","ENETUNREACH","EHOSTUNREACH","UND_ERR_CONNECT_TIMEOUT"].includes(code);
      throw error;
    }
  };
  // JSON-RPC istemcisi oluşturur ve seçilen sağlayıcıya bağlanır. Görev mesajını gönderir ve çıktıyı toplar.
  const factory = new ClientFactory({ transports: [new JsonRpcTransportFactory({ fetchImpl: guardedFetch })] });
  // Registry'nin doğruladığı arayüz snapshot'ı kullanılır; uzak karttan yeni bir adres takip edilmez.
  const client = await factory.createFromAgentCard(AgentCard.fromJSON({ name: selected.name, version: "0.1.0",
    supportedInterfaces: [{ url: selected.endpoint, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
    capabilities: { streaming: true }, defaultInputModes: ["application/json"], defaultOutputModes: ["application/json"],
    skills: [{ id: cap.skillId, name: profile, description: profile, tags: ["text"] }] }));
  let state = TaskState.TASK_STATE_UNSPECIFIED;
  let grpcReported = false;
  let grpc: NonNullable<Child["trace"]>["grpc"];
  let result: SpecialistResult | undefined;
  // Görev çıktısını okur ve geçerliliğini kontrol eder. (Tek parça artifact)
  const readArtifact = (artifact: Artifact) => {
    const wire = Artifact.toJSON(artifact) as { metadata?: {ifaGrpc?:unknown;start?:unknown;end?:unknown}; parts?: { mediaType?:string; data?: unknown }[] };
    if (wire.parts?.length !== 1 || wire.parts[0].mediaType !== "application/json" || !contract.verifies(wire.parts[0].data,invocationId)) throw new Error("invalid_artifact");
    const {mode,output}=wire.parts[0].data;
    if(hybrid && ((mode==="model" && !grant) || (mode!=="model" && policy==="always"))) throw Error("invalid_llm_mode");
    grpcReported = mode === "model" && wire.metadata?.ifaGrpc === true;
    const {start,end} = wire.metadata ?? {};
    const sentAt = child.trace?.attempts.at(-1)?.startedAt;
    grpc = grpcReported && typeof start==="number" && typeof end==="number" &&
      sentAt!==undefined && start>=sentAt && end>=start && end<=Date.now()
      ? {startedAt:start,endedAt:end,ms:end-start,status:"completed"} : undefined;
    result = {profile,mode,output};
    if (child.skill!=="dynamic" && !validResult(profile,result)) throw Error("invalid_artifact");
  };
  onSubmission(true);
  try {
    // Görevin agent'a gönderilmesi ve çıktının toplanması. Sürekli güncellenir. (Streaming)
    for await (const event of client.sendMessageStream(SendMessageRequest.fromJSON({ message: {
      messageId: randomUUID(), role: "ROLE_USER", parts: [{ mediaType: "application/json", data }],
    } }), { signal })) {
      const payload = event.payload;
      if (payload?.$case === "task") { // Görev gönderilmiş ve agent tarafından işleniyor. (Görev kimliği ve durum güncellenir)
        child.remoteTaskId = payload.value.id; // Bağlantı koparsa önemli (Yeniden bağlanma)
        state = payload.value.status?.state ?? state;
        for (const artifact of payload.value.artifacts) readArtifact(artifact);
      } else if (payload?.$case === "artifactUpdate") { // Görev çıktısı güncelleniyor. (Chunked artifact desteklenmez; tek parça olmalı)
        if (payload.value.append || !payload.value.lastChunk || !payload.value.artifact) throw new Error("chunked_artifact_not_supported");
        readArtifact(payload.value.artifact);
      } else if (payload?.$case === "statusUpdate") { // Görev durumu güncelleniyor. (Durum değişikliği)
        state = payload.value.status?.state ?? state;
      }
      changed();
    }
  } catch {
    // Görev gönderildikten sonra bağlantı koparsa, görev durumu ve çıktısı yeniden alınır. (Yeniden bağlanma)
    if (!child.remoteTaskId && connectionFailed && !signal.aborted) {
      onSubmission(false);
      child.state = "failed";
      child.error = "provider_failed";
      return true;
    }
    if (!child.remoteTaskId || signal.aborted) throw new Error("execution_unknown");
    const task = await client.getTask({ id: child.remoteTaskId, tenant: "" }, { signal });
    state = task.status?.state ?? TaskState.TASK_STATE_UNSPECIFIED;
    result = undefined;
    for (const artifact of task.artifacts) readArtifact(artifact);
  }
  // Görev durumu ve çıktısı güncellenir. (Terminal durum)
  if (state === TaskState.TASK_STATE_COMPLETED && result) {
    if (child.trace && grpcReported) { child.trace.grpcReported = true; child.trace.grpc = grpc; }
    child.state = "completed"; child.output = result;
  }
  // Görev durumu başarısız veya iptal edilmişse, hata kodu güncellenir. (Terminal durum)
  else if ([TaskState.TASK_STATE_FAILED, TaskState.TASK_STATE_CANCELED, TaskState.TASK_STATE_REJECTED].includes(state)) {
    child.state = "failed"; child.error = "provider_failed";
  }
  // Görev durumu bilinmiyorsa, hata kodu güncellenir. (Terminal durum)
   else {
    child.state = "unknown"; child.error = "terminal_result_unavailable";
  }
  return !hybrid && (state === TaskState.TASK_STATE_FAILED || state === TaskState.TASK_STATE_REJECTED);
}
