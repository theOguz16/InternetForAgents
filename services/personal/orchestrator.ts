import { registryHeaders } from "../shared/registry-access.js";
import { randomUUID } from "node:crypto"; //Her gönderilen mesaj için benzersiz kimlik oluşturur.
import { AgentCard, Artifact, SendMessageRequest, TaskState } from "@a2a-js/sdk"; //AgentCard: Agentın kimliği yetenekleri ve bağlantı bilgileri. Artifact: Görev çıktısı. SendMessageRequest: Agent'a gönderilen mesaj. TaskState: Görev durumu.
import { ClientFactory, JsonRpcTransportFactory } from "@a2a-js/sdk/client"; // ClientFactory: Agent ile iletişim kurmak için istemci oluşturur. JsonRpcTransportFactory: JSON-RPC protokolü üzerinden iletişim sağlar.
import { profiles, validResult, type Specialist, type SpecialistResult } from "../shared/contracts.js"; //Profiles: Uzman profilleri. validResult: Görev çıktısının geçerliliğini kontrol eder. Specialist: Uzman türü. SpecialistResult: Uzman çıktısı türü.


// Ana agentın oluşturduğu alt görevlerin durumu ve çıktısı.
export interface Child {
  agentId?: string;
  stepId?: string;
  skill: Specialist;
  state: "waiting" | "skipped" | "discovering" | "working" | "completed" | "failed" | "unknown";
  selectedAgent?: { id: string; name: string };
  selectionReason?: string;
  remoteTaskId?: string;
  output?: SpecialistResult;
  error?: string;
}
interface Candidate { visibility?: string; privateAt?: number; mine?: boolean; id: string; name: string; endpoint: string; profiles: string[] }

// Alt görevleri çalıştırmak için kayıt defteri ile iletişim kurar ve uygun sağlayıcıyı seçer. Seçilen sağlayıcıya göre görev gönderir ve çıktıyı toplar.
export async function runChild(child: Child, text: string, registryUrl: string, allowed: Set<string>, signal: AbortSignal, changed: () => void, owner?: string, publishedAt?: string) {
  let submitted = false;
  try {
    //Dinamik agent keşfi: Kayıt defterinden uygun sağlayıcıları alır ve izinli olanlar arasından seçim yapar. (Loose coupling)
    const profile = profiles[child.skill];
    const url = new URL("/v1/agents", registryUrl);
    url.searchParams.set("profile", profile);
    const response = await fetch(url, { headers:registryHeaders(owner,publishedAt), signal, redirect: "error" });
    if (!response.ok) throw new Error("discovery_failed");
    const body = await response.json() as { agents?: Candidate[] };
    if (!Array.isArray(body.agents) || body.agents.length > 100) throw new Error("invalid_registry_response");
    // Aday sağlayıcıları filtreler ve kimlik sırasına göre ilkini seçer. (Deterministic selection)
    const candidates = body.agents.filter(candidate => {
      try {
        const endpoint = new URL(candidate.endpoint);
        if (child.agentId && candidate.id !== child.agentId) return false;
        if (candidate.visibility === "deprecated" && !candidate.mine && !publishedAt) return false;
        if (candidate.visibility === "private" && !candidate.mine) return false;
        return typeof candidate.id === "string" && typeof candidate.name === "string" && candidate.profiles.includes(profile)
          && allowed.has(endpoint.origin) && endpoint.pathname === "/a2a" && !endpoint.username && !endpoint.password && !endpoint.search && !endpoint.hash;
      } catch { return false; }
    }).sort((a, b) => Number(a.visibility === "deprecated") - Number(b.visibility === "deprecated") || a.id.localeCompare(b.id)); // Kimlik sırasına göre sıralama, seçimde deterministiklik sağlar.
    const selected = candidates[0];
    if (!selected) throw new Error("no_provider");
    child.selectedAgent = { id: selected.id, name: selected.name };
    child.selectionReason = child.agentId ? "Bu adım belirli bir sağlayıcıya sabitlendi." : "Uyumlu sağlayıcılar arasında aktif olanlara öncelik verildi.";
    if (selected.visibility === "deprecated" && selected.privateAt)
      child.selectionReason += " Özel erişime geçiş tarihi " + new Date(selected.privateAt).toISOString();
    child.state = "working"; changed();

    // Registry yalnızca adres buldurur. Görev verisi doğrudan seçilen uzmana gider.
    const guardedFetch: typeof fetch = (input, init) => {
      const target = new URL(input instanceof Request ? input.url : String(input));
      if (target.href !== selected.endpoint) throw new Error("endpoint_not_allowed");
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      if (target.origin === "http://127.0.0.1:4107" && process.env.EXTRA_AGENT_TOKEN)
        headers.set("x-ifa-agent",process.env.EXTRA_AGENT_TOKEN);
      return fetch(input, { ...init, headers, signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])]), redirect: "error" });
    };
    // JSON-RPC istemcisi oluşturur ve seçilen sağlayıcıya bağlanır. Görev mesajını gönderir ve çıktıyı toplar.
    const factory = new ClientFactory({ transports: [new JsonRpcTransportFactory({ fetchImpl: guardedFetch })] });
    // Registry'nin doğruladığı arayüz snapshot'ı kullanılır; uzak karttan yeni bir adres takip edilmez.
    const client = await factory.createFromAgentCard(AgentCard.fromJSON({ name: selected.name, version: "0.1.0",
      supportedInterfaces: [{ url: selected.endpoint, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
      capabilities: { streaming: true }, defaultInputModes: ["application/json"], defaultOutputModes: ["application/json"],
      skills: [{ id: profile, name: profile, description: profile, tags: ["text"] }] }));
    let state = TaskState.TASK_STATE_UNSPECIFIED;
    let result: SpecialistResult | undefined;
    // Görev çıktısını okur ve geçerliliğini kontrol eder. (Tek parça artifact)
    const readArtifact = (artifact: Artifact) => {
      const wire = Artifact.toJSON(artifact) as { parts?: { data?: unknown }[] };
      if (wire.parts?.length !== 1 || !validResult(profile, wire.parts[0].data)) throw new Error("invalid_artifact");
      result = wire.parts[0].data;
    };
    submitted = true;
    try {
      // Görevin agent'a gönderilmesi ve çıktının toplanması. Sürekli güncellenir. (Streaming)
      for await (const event of client.sendMessageStream(SendMessageRequest.fromJSON({ message: {
        messageId: randomUUID(), role: "ROLE_USER", parts: [{ mediaType: "application/json", data: { profile, text } }],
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
      if (!child.remoteTaskId || signal.aborted) throw new Error("execution_unknown");
      const task = await client.getTask({ id: child.remoteTaskId, tenant: "" }, { signal });
      state = task.status?.state ?? TaskState.TASK_STATE_UNSPECIFIED;
      result = undefined;
      for (const artifact of task.artifacts) readArtifact(artifact);
    }
    // Görev durumu ve çıktısı güncellenir. (Terminal durum)
    if (state === TaskState.TASK_STATE_COMPLETED && result) {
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
  } catch (error) {
    child.state = submitted ? "unknown" : "failed";
    child.error = signal.aborted ? "deadline_exceeded" : !submitted && error instanceof Error && ["no_provider", "discovery_failed", "invalid_registry_response"].includes(error.message) ? error.message : submitted ? "execution_unknown" : "discovery_failed";
  } finally { changed(); }
}
