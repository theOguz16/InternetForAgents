import { Router } from "express";
import { RegistryStore } from "./infrastructure/store.js";
import { createRegistry } from "./application/registry.js";
import { mountRest } from "./integration/rest.js";
import { mountSoap } from "./integration/soap.js";

export function registryRouter(allowedOrigins:Set<string>, store = new RegistryStore(":memory:")) {
  const router = Router();
  const token = process.env.REGISTRY_TOKEN;
  const registry = createRegistry(allowedOrigins, store, Boolean(token));
  router.use((req,res,next)=>{
    const trusted = token && req.get("x-ifa-registry") === token;
    res.locals.owner = trusted ? req.get("x-ifa-owner") : token ? undefined : "system";
    res.locals.published = trusted ? Date.parse(req.get("x-ifa-published") ?? "") : NaN;
    next();
  });
  mountRest(router,registry);
  mountSoap(router,registry);
  return router;
}
