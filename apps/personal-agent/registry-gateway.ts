import { registryCall } from "../../packages/shared/registry-soap.js";
import { Router } from "express";
import { registryHeaders } from "../../packages/shared/registry-access.js";

import type { PersonalStore } from "./store.js";

export function registryGateway(registryOrigin: string, store: PersonalStore) {
  const router = Router();
  router.all(["/agents","/agents/:id"],async(req,res)=>{
    const id = req.params.id;
    if (id ? req.method !== "PATCH" || !/^[a-f0-9-]{36}$/.test(String(id)) : !["GET","POST"].includes(req.method))
      return res.sendStatus(405);
    try {
      const action = id ? "SetVisibility" : req.method==="POST" ? "RegisterAgent" : "DiscoverAgents";
      const fields = id ? {id,visibility:req.body?.visibility} : req.method==="POST" ? req.body??{} : {};
      const upstream = await registryCall(registryOrigin,action,fields,registryHeaders(res.locals.owner),AbortSignal.timeout(6000));
      const data = await upstream.json();
      if (req.method === "GET" && upstream.ok) {
        data.warnings = store.workflows(res.locals.owner).pins().filter(pin =>
          !data.agents.some((agent: {id:string;mine:boolean;visibility:string}) =>
            pin.agentId === agent.id && (agent.mine || agent.visibility === "public")));
      }
      res.status(upstream.status).json(data);
    } catch {res.status(503).json({error:"registry_unavailable"});}
  });
  return router;
}
