import { text, type Router } from "express";
import { readEnvelope, soapReply } from "../../../packages/shared/registry-soap.js";
import { operations, registryWsdl, type Operation } from "../contracts/wsdl.js";
import type { Registry, RegistryResult } from "../application/registry.js";

export function mountSoap(router:Router, registry:Registry) {
  router.get("/soap",(req,res)=>{
    const host=req.get("host")??"";
    if(!/^[a-zA-Z0-9.:[\]-]+$/.test(host)) return res.sendStatus(400);
    res.type("text/xml").send(registryWsdl(req.protocol+"://"+host+"/v1/soap"));
  });
  router.post("/soap",text({type:"text/xml",limit:"64kb"}),async(req,res)=>{
    let op:Operation;
    let fields:Record<string,string>;
    try {
      const body=readEnvelope(req.body);
      op=Object.keys(body)[0] as Operation;
      if(!Object.hasOwn(operations,op)) throw Error();
      fields=body[op] || {};
      const allowed:readonly string[]=operations[op];
      if(typeof fields!=="object" || Object.entries(fields).some(([k,v])=>!allowed.includes(k)||typeof v!=="string") ||
         (allowed.includes("id") && !fields.id)) throw Error();
    } catch {
      return res.status(500).type("text/xml").send(soapReply("DiscoverAgents",400,{error:"invalid_soap"}));
    }
    function send({status,data}:RegistryResult) {
      return res.status(status>=400?500:200).type("text/xml").send(soapReply(op,status,data));
    }
    switch(op){
      case "DiscoverAgents": return send(registry.discover(fields.profile,res.locals));
      case "GetAgentDetails": return send(registry.details(fields.id,res.locals));
      case "RegisterAgent": return send(await registry.register(fields,res.locals));
      case "SetVisibility": return send(registry.setVisibility(fields.id,fields,res.locals));
    }
  });
}
