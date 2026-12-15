import { graceMs } from "../shared/registry-access.js";
import { OwnershipConflict } from "./store.js";
import { Router } from "express";
import { RegistryStore, RegistryCapacityError, CapabilityVersionConflict, type Entry } from "./store.js";
import { validateManifest, ManifestError } from "../capabilities/manifest.js";
import { fetchJson } from "./fetch-json.js";
import { validateRegistryCard, CardValidationError } from "../capabilities/agent-card.js";
import {
  createLegacyRegistration,
  createManifestRegistration,
  matchesProfileFilter,
  parseRegistrationRequest,
  RegistrationRequestError,
  type RegistrationRequest,
} from "./registration.js";

// Yalnızca operatörün seçtiği sabit origin'lere erişilir; redirect takip edilmez.
// Yerel geliştirme politikasıdır; paylaşılan ağ için DNS/IP sabitleme ve kimlik gerekir.
export function registryRouter(allowedOrigins: Set<string>, store: RegistryStore = new RegistryStore(":memory:")) {
  const router = Router();
  router.use((req,res,next)=>{
    const token = process.env.REGISTRY_TOKEN;
    const trusted = token && req.get("x-ifa-registry") === token;
    res.locals.owner = trusted ? req.get("x-ifa-owner") : token ? undefined : "system";
    res.locals.published = trusted ? Date.parse(req.get("x-ifa-published") ?? "") : NaN;
    if (token && (!trusted || !res.locals.owner) && req.method !== "GET") return res.sendStatus(403);
    next();
  });
  function present(entry: Entry, owner?: string, published = NaN) {
    const access = store.access(entry.id);
    if (!access) return;
    const mine = access.owner === owner;
    const deadline = access.private_at === null ? null : Number(access.private_at);
    const visibility = deadline === null ? "public" : deadline > Date.now() ? "deprecated" : "private";
    if (!mine && visibility === "private") return;
    if (!mine && visibility === "deprecated" && Number.isFinite(published) && published >= deadline! - graceMs) return;
    return process.env.REGISTRY_TOKEN ? {...entry, mine, visibility, privateAt:deadline} : entry;
  }
  router.patch("/agents/:id", (req,res)=>{
    const access = store.access(req.params.id);
    if (!access || access.owner !== res.locals.owner || access.owner === "system") return res.sendStatus(404);
    const visibility = req.body?.visibility;
    if (visibility !== "public" && visibility !== "private") return res.sendStatus(422);
    const deadline = visibility === "public" ? null : Number(access.private_at ?? Date.now()+graceMs);
    store.change(req.params.id,res.locals.owner,deadline);
    res.json(present(store.get(req.params.id)!,res.locals.owner));
  });
  // Diskte kalmış kayıtlar da güncel ağ iznine uymalıdır. İzin kaldırılınca
  // kayıt saklanır ama keşifte ve tekil okumada görünmez; ağa istek gönderilmez.
  const visible = (entry: Entry) => {
    try { return allowedOrigins.has(new URL(entry.cardUrl).origin) && allowedOrigins.has(new URL(entry.endpoint).origin); }
    catch { return false; }
  };
  router.post("/agents", async (req, res) => {
    let request: RegistrationRequest;
    try {
      const visibility = req.body?.visibility;
      if (visibility !== undefined && (!process.env.REGISTRY_TOKEN || !["public","private"].includes(visibility))) return res.sendStatus(422);
      const body = {...req.body};
      delete body.visibility;
      request = parseRegistrationRequest(body, allowedOrigins);
    } catch (error) {
      if (error instanceof RegistrationRequestError) {
        res.status(error.status).json({ error: error.code });
        return;
      }
      res.status(422).json({ error: "card_validation_failed" });
      return;
    }
    try {
      const card = validateRegistryCard(await fetchJson(request.cardUrl, 65536), request.cardUrl);
      const registeredAt = new Date().toISOString();
      // Legacy metin kaydı ile manifest kaydı ayrı DTO kurucularıyla işlenir;
      // böylece manifest akışı eski profil listesine hiç dokunmaz.
      const registration = request.kind === "manifest"
        ? createManifestRegistration(
            card,
            request.cardUrl,
            validateManifest(await fetchJson(request.manifestUrl, 131072), card.skillIds),
            request.manifestUrl,
            registeredAt,
          )
        : createLegacyRegistration(card, request.cardUrl, registeredAt);
      try {
        const { entry, created } = store.save(registration,res.locals.owner,req.body.visibility === "private" ? Date.now() : null);
        res.status(created ? 201 : 200).json(present(entry,res.locals.owner));
      } catch (error) {
        if (error instanceof OwnershipConflict) return res.sendStatus(409);
        // Disk hatası kartın geçersiz olduğu anlamına gelmez; istemciye ayrı hata döneriz.
        res.status(error instanceof RegistryCapacityError || error instanceof CapabilityVersionConflict ? 409 : 503).json({ error: error instanceof RegistryCapacityError ? "registry_capacity" : error instanceof CapabilityVersionConflict ? "capability_version_conflict" : "registry_storage_unavailable" });
      }
    } catch (error) {
      if (error instanceof ManifestError || error instanceof CardValidationError) { res.status(422).json({ error: error.code, path: error.path }); return; }
      res.status(422).json({ error: "card_validation_failed" });
    }
  });
  router.get("/agents", (req, res) => {
    const profile = req.query.profile;
    if (profile !== undefined && (typeof profile !== "string" || profile.length < 1 || profile.length > 128)) { res.status(400).json({ error: "invalid_profile" }); return; }
    // Bu kayıt anındaki snapshot'tır; anlık erişilebilirlik veya güven puanı değildir.
    try {
      res.json({ agents: store.list().filter(entry => visible(entry) && (!profile || matchesProfileFilter(entry, profile))).map(e=>present(e,res.locals.owner,res.locals.published)).filter(Boolean), storage: store.storage });
    } catch { res.status(503).json({ error: "registry_storage_unavailable" }); }
  });
  router.get("/agents/:id", (req, res) => {
    let entry: Entry | undefined;
    try { entry = store.get(req.params.id); }
    catch { res.status(503).json({ error: "registry_storage_unavailable" }); return; }
    if (!entry || !visible(entry)) { res.status(404).json({ error: "agent_not_found" }); return; }
    const result = present(entry,res.locals.owner);
    if (!result) return res.sendStatus(404);
    res.json(result);
  });
  return router;
}
