import type { Response, Router } from "express";
import type { Registry, RegistryResult } from "../application/registry.js";

function send(res:Response,{status,data}:RegistryResult) {
  return data===undefined ? res.sendStatus(status) : res.status(status).json(data);
}

export function mountRest(router:Router, registry:Registry) {
  router.patch("/agents/:id",(req,res)=>send(res,registry.setVisibility(req.params.id,req.body,res.locals)));
  router.post("/agents",async(req,res)=>send(res,await registry.register(req.body,res.locals)));
  router.get("/agents",(req,res)=>send(res,registry.discover(req.query.profile,res.locals)));
  router.get("/agents/:id",(req,res)=>send(res,registry.details(req.params.id,res.locals)));
}
