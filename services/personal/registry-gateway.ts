import { Router } from "express";
import { registryHeaders } from "../shared/registry-access.js";

import type { PersonalStore } from "./store.js";

export function registryGateway(registryOrigin: string, store: PersonalStore) {
  const router = Router();
  router.all(["/agents","/agents/:id"],async(req,res)=>{
    const id = req.params.id;
    if (id ? req.method !== "PATCH" || !/^[a-f0-9-]{36}$/.test(String(id)) : !["GET","POST"].includes(req.method))
      return res.sendStatus(405);
    try {
      const upstream = await fetch(new URL("/v1/agents"+(id?"/"+id:""),registryOrigin),{
        method:req.method, headers:{"Content-Type":"application/json",...registryHeaders(res.locals.owner)},
        body:req.method==="GET"?undefined:JSON.stringify(req.body),redirect:"error",signal:AbortSignal.timeout(6000)
      });
      if (!upstream.headers.get("content-type")?.includes("application/json")) return res.status(upstream.status).json({error:"registry_rejected"});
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
