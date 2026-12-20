import { registryCall } from "../../../packages/shared/registry-soap.js";
import { registryHeaders } from "../../../packages/shared/registry-access.js";

export interface Candidate { manifest: import("../../../packages/capabilities/manifest.js").Manifest; visibility?: string; privateAt?: number; mine?: boolean; id: string; name: string; endpoint: string; profiles: string[] }

export async function discoverAgents(registryUrl:string, profile:string, signal:AbortSignal,
  owner?:string, publishedAt?:string):Promise<Candidate[]> {
  const response = await registryCall(registryUrl,"DiscoverAgents",{profile},registryHeaders(owner,publishedAt),signal);
  if (!response.ok) throw new Error("discovery_failed");
  const body = await response.json() as { agents?: Candidate[] };
  if (!Array.isArray(body.agents) || body.agents.length > 100) throw new Error("invalid_registry_response");
  return body.agents;
}
