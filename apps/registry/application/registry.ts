import { graceMs } from "../../../packages/shared/registry-access.js";
import { OwnershipConflict, RegistryCapacityError, CapabilityVersionConflict, type RegistryStorage } from "./storage.js";
import type { Entry } from "../registration.js";
import { validateManifest, ManifestError } from "../../../packages/capabilities/manifest.js";
import { fetchJson } from "../fetch-json.js";
import { validateRegistryCard, CardValidationError } from "../../../packages/capabilities/agent-card.js";
import {
  createManifestRegistration,
  matchesProfileFilter,
  parseRegistrationRequest,
  RegistrationRequestError,
  type RegistrationRequest,
} from "../registration.js";

export interface RegistryContext { owner?: string; published?: number }
export interface RegistryResult { status:number; data?:unknown }
function result(status:number,data?:unknown): RegistryResult { return {status,data}; }

export function createRegistry(allowedOrigins:Set<string>, store:RegistryStorage, withOwnership:boolean) {
  function present(entry: Entry, owner?: string, published = NaN) {
    const access = store.access(entry.id);
    if (!access) return;
    const mine = access.owner === owner;
    const deadline = access.private_at === null ? null : Number(access.private_at);
    const visibility = deadline === null ? "public" : deadline > Date.now() ? "deprecated" : "private";
    if (!mine && visibility === "private") return;
    if (!mine && visibility === "deprecated" && Number.isFinite(published) && published >= deadline! - graceMs) return;
    return withOwnership ? {...entry, mine, visibility, privateAt:deadline} : entry;
  }
  function setVisibility(id:string, body:{visibility?:string}, context:RegistryContext) {
    if (!context.owner) return result(403);
    const access = store.access(id);
    if (!access || access.owner !== context.owner || access.owner === "system") return result(404);
    const visibility = body?.visibility;
    if (visibility !== "public" && visibility !== "private") return result(422);
    const deadline = visibility === "public" ? null : Number(access.private_at ?? Date.now()+graceMs);
    store.change(id,context.owner,deadline);
    return result(200,present(store.get(id)!,context.owner));
  }
  // Diskte kalmış kayıtlar da güncel ağ iznine uymalıdır. İzin kaldırılınca
  // kayıt saklanır ama keşifte ve tekil okumada görünmez; ağa istek gönderilmez.
  const visible = (entry: Entry) => {
    try { return allowedOrigins.has(new URL(entry.cardUrl).origin) && allowedOrigins.has(new URL(entry.endpoint).origin); }
    catch { return false; }
  };
  async function register(input:Record<string,unknown>,context:RegistryContext) {
    if (!context.owner) return result(403);
    let request: RegistrationRequest;
    try {
      const visibility = input?.visibility;
      if (visibility !== undefined && (!withOwnership || (visibility !== "public" && visibility !== "private"))) return result(422);
      const body = {...input};
      delete body.visibility;
      request = parseRegistrationRequest(body, allowedOrigins);
    } catch (error) {
      if (error instanceof RegistrationRequestError) {
        return result(error.status,{ error: error.code });
      }
      return result(422,{ error: "card_validation_failed" });
    }
    try {
      const card = validateRegistryCard(await fetchJson(request.cardUrl, 65536), request.cardUrl);
      const registeredAt = new Date().toISOString();
      const registration = createManifestRegistration(
            card,
            request.cardUrl,
            validateManifest(await fetchJson(request.manifestUrl, 131072), card.skillIds),
            request.manifestUrl,
            registeredAt,
          );
      try {
        const { entry, created } = store.save(registration,context.owner,input.visibility === "private" ? Date.now() : null);
        return result(created ? 201 : 200,present(entry,context.owner));
      } catch (error) {
        if (error instanceof OwnershipConflict) return result(409);
        // Disk hatası kartın geçersiz olduğu anlamına gelmez; istemciye ayrı hata döneriz.
        return result(error instanceof RegistryCapacityError || error instanceof CapabilityVersionConflict ? 409 : 503,{ error: error instanceof RegistryCapacityError ? "registry_capacity" : error instanceof CapabilityVersionConflict ? "capability_version_conflict" : "registry_storage_unavailable" });
      }
    } catch (error) {
      if (error instanceof ManifestError || error instanceof CardValidationError) { return result(422,{ error: error.code, path: error.path }); }
      return result(422,{ error: "card_validation_failed" });
    }
  }
  function discover(profile:unknown,context:RegistryContext) {
    if (profile !== undefined && (typeof profile !== "string" || profile.length < 1 || profile.length > 128)) { return result(400,{ error: "invalid_profile" }); }
    // Bu kayıt anındaki snapshot'tır; anlık erişilebilirlik veya güven puanı değildir.
    try {
      return result(200,{ agents: store.list().filter(entry => visible(entry) && (!profile || matchesProfileFilter(entry, profile))).map(e=>present(e,context.owner,context.published)).filter(Boolean), storage: store.storage });
    } catch { return result(503,{ error: "registry_storage_unavailable" }); }
  }
  function details(id:string,context:RegistryContext) {
    let entry: Entry | undefined;
    try { entry = store.get(id); }
    catch { return result(503,{ error: "registry_storage_unavailable" }); }
    if (!entry || !visible(entry)) { return result(404,{ error: "agent_not_found" }); }
    const agent = present(entry,context.owner);
    if (!agent) return result(404);
    return result(200,agent);
  }
  return {register, discover, details, setVisibility};
}
export type Registry = ReturnType<typeof createRegistry>;
