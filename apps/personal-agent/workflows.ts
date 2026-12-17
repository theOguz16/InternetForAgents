import { registryCall } from "../../packages/shared/registry-soap.js";
import { profiles } from "../../packages/shared/contracts.js";
import { discoverAgents } from "./integration/discovery.js";
import { preparePublished } from "./application/published.js";
import { registryHeaders } from "../../packages/shared/registry-access.js";

import type { WorkflowDefinition } from "./domain/workflow.js";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Router } from "express";
import { parseWorkflow } from "./application/workflow-definition.js";


export function initializeWorkflows(db: DatabaseSync) {
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS workflows (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL,
      draft_json TEXT NOT NULL CHECK(json_valid(draft_json)),
      revision INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS workflows_owner ON workflows(owner_id, updated_at);
    CREATE TABLE IF NOT EXISTS workflow_versions (
      workflow_id TEXT NOT NULL REFERENCES workflows(id),
      version TEXT NOT NULL, definition_json TEXT NOT NULL CHECK(json_valid(definition_json)),
      published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(workflow_id, version)
    );
    CREATE TABLE IF NOT EXISTS service_routes (
      owner TEXT NOT NULL, slug TEXT NOT NULL, workflow_id TEXT NOT NULL, version TEXT NOT NULL,
      PRIMARY KEY(owner,slug),
      FOREIGN KEY(workflow_id,version) REFERENCES workflow_versions(workflow_id,version)
    );
  `);
  const find = db.prepare("SELECT * FROM workflows WHERE id=? AND owner_id=?");
  return (owner: string) => ({
    service: (slug:string) => db.prepare("SELECT workflow_id AS id,version FROM service_routes WHERE owner=? AND slug=?").get(owner,slug),
    routes: (id:string,version:string) => db.prepare("SELECT slug FROM service_routes WHERE owner=? AND workflow_id=? AND version=? ORDER BY slug").all(owner,id,version),
    expose(id:string,version:string,slug:string) {
      return db.prepare(`INSERT INTO service_routes(owner,slug,workflow_id,version)
        SELECT owner_id,?,workflow_id,version FROM workflow_versions JOIN workflows ON workflows.id=workflow_id
        WHERE owner_id=? AND workflow_id=? AND version=? ON CONFLICT DO NOTHING`).run(slug,owner,id,version).changes;
    },
    pins: () => db.prepare(`SELECT workflow_id,version,json_extract(step.value,'$.agentId') AS agentId,
      json_extract(step.value,'$.id') AS stepId FROM workflow_versions
      JOIN workflows ON workflows.id=workflow_id, json_each(definition_json,'$.steps') AS step
      WHERE owner_id=? AND json_extract(step.value,'$.agentId') IS NOT NULL`).all(owner),
    find: (id: string) => find.get(id, owner),
    list: () => db.prepare("SELECT id,name,revision,updated_at FROM workflows WHERE owner_id=? ORDER BY updated_at DESC,id").all(owner),
    create(name: string, json: string) {
      const id = randomUUID();
      db.prepare("INSERT INTO workflows(id,owner_id,name,draft_json) VALUES(?,?,?,?)").run(id,owner,name,json);
      return id;
    },
    update(id: string, revision: number, name: string, json: string) {
      return db.prepare(`UPDATE workflows SET name=?,draft_json=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP
        WHERE id=? AND owner_id=? AND revision=?`).run(name,json,id,owner,revision).changes;
    },
    publish(id: string, revision: number) {
      // Sürüm numarası ve tanım aynı taslaktan tek SQL işleminde kopyalanır.
      return db.prepare(`INSERT INTO workflow_versions(workflow_id,version,definition_json,published_at)
        SELECT id,json_extract(draft_json,'$.version'),draft_json,strftime('%Y-%m-%d %H:%M:%f','now') FROM workflows
        WHERE id=? AND owner_id=? AND revision=?
        ON CONFLICT(workflow_id,version) DO NOTHING`).run(id,owner,revision).changes;
    },
    versions: (id: string) => db.prepare(`SELECT version,published_at FROM workflow_versions
      JOIN workflows ON workflows.id=workflow_id WHERE workflow_id=? AND owner_id=? ORDER BY workflow_versions.rowid DESC`).all(id,owner),
    published: () => db.prepare(`SELECT workflow_id,version,definition_json FROM workflow_versions
      JOIN workflows ON workflows.id=workflow_id WHERE owner_id=? ORDER BY workflow_versions.rowid DESC`).all(owner),
    version: (id: string, version: string) => db.prepare(`SELECT definition_json,published_at FROM workflow_versions
      JOIN workflows ON workflows.id=workflow_id WHERE workflow_id=? AND owner_id=? AND version=?`).get(id,owner,version),
  });
}

export function workflowRouter(forOwner: ReturnType<typeof initializeWorkflows>, registryUrl: string) {
  const router = Router();
  router.get("/", (_req,res) => res.json({ workflows: forOwner(res.locals.owner ?? "local-demo").list() }));
  router.get("/agents", (_req,res) => {
    const repo = forOwner(res.locals.owner ?? "local-demo");
    const agents = repo.published().flatMap(row=>{
      const id = String(row.workflow_id);
      const def = JSON.parse(String(row.definition_json));
      const plan = preparePublished(def,repo.version,[id]);
      const outputs = Object.values(plan?.fields ?? {}).flat();
      if (plan?.parameters || !outputs.length || outputs.length > 16 || new Set(outputs).size !== outputs.length) return [];
      return [{id,version:row.version,title:def.title,outputs,optionalOutputs:[...plan!.optionalOutputs]}];
    });
    res.json({agents});
  });
  router.post("/", (req,res) => {
    const parsed = parseWorkflow(req.body ?? null);
    if (!parsed.ok) return res.status(422).json({error:"invalid_workflow", issues:parsed.errors});
    const id = forOwner(res.locals.owner ?? "local-demo").create(parsed.workflow.title, JSON.stringify(parsed.workflow));
    return res.status(201).location("/v1/workflows/"+id).json({id,revision:1});
  });
  router.param("id", (_req,res,next,id) => {
    const draft = forOwner(res.locals.owner ?? "local-demo").find(id);
    if (!draft) return res.status(404).json({error:"workflow_not_found"});
    res.locals.draft = draft;
    next();
  });
  router.get("/:id", (req,res) => {
    const {revision,draft_json} = res.locals.draft;
    res.json({id:req.params.id,revision,definition:JSON.parse(draft_json),versions:forOwner(res.locals.owner ?? "local-demo").versions(req.params.id)});
  });
  router.put("/:id", (req,res) => {
    const parsed = parseWorkflow(req.body?.definition ?? null);
    if (!parsed.ok) return res.status(422).json({error:"invalid_workflow",issues:parsed.errors});
    const {revision} = req.body;
    if (revision !== res.locals.draft.revision || !forOwner(res.locals.owner ?? "local-demo").update(req.params.id,revision,parsed.workflow.title,JSON.stringify(parsed.workflow)))
      return res.status(409).json({error:"stale_revision"});
    return res.json({id:req.params.id,revision:revision+1});
  });
  router.post("/:id/versions", async (req,res) => {
    const revision = req.body?.revision;
    if (revision !== res.locals.draft.revision) return res.status(409).json({error:"stale_revision"});
    const definition: WorkflowDefinition = JSON.parse(res.locals.draft.draft_json);
    const repo = forOwner(res.locals.owner ?? "local-demo");
    if (definition.steps.some(s=>s.capability.id.startsWith("workflow/")) &&
        !preparePublished(definition,repo.version,[req.params.id]))
      return res.status(422).json({error:"invalid_composite"});
    for (const step of definition.steps) {
      if (step.capability.id.startsWith("workflow/")) {
        if(step.llmPolicy) return res.status(422).json({error:"invalid_llm_policy"});
        continue;
      }
      const builtIn = step.capability.version==="1.0.0" && Object.values(profiles).some(id=>id===step.capability.id);
      if(builtIn && step.llmPolicy) return res.status(422).json({error:"invalid_llm_policy"});
      if (!builtIn) {
        try {
          const candidates=await discoverAgents(registryUrl,step.capability.id,AbortSignal.timeout(4000),res.locals.owner);
          const cap=candidates.filter(a=>(!step.agentId || a.id===step.agentId) && (a.mine || a.visibility!=="deprecated"))
            .flatMap(a=>a.manifest.capabilities).find(c=>c.id===step.capability.id && c.version===step.capability.version);
          if (!cap) return res.status(422).json({error:"provider_unavailable"});
          if(step.llmPolicy && cap.executionMode!=="hybrid") return res.status(422).json({error:"invalid_llm_policy"});
          const fields=cap.inputSchema.properties as Record<string,{type:string}>;
          const required=(cap.inputSchema.required??[]) as string[];
          const mismatch=Object.entries(step.input).some(([key,ref])=>{
            if (!Object.hasOwn(fields,key)) return true;
            const p=definition.parameters?.find(p=>"/"+p.name===ref.pointer);
            const type=fields[key].type==="integer"?"number":fields[key].type;
            if(ref.source==="step" || !definition.parameters) return key!=="text" || type!=="string";
            return !p || p.type!==type || (step.required && required.includes(key) && !p.required);
          });
          if (mismatch || required.some(k=>!Object.hasOwn(step.input,k)) ||
              step.outputs.some(k=>!Object.hasOwn(cap.outputSchema.properties as object,k.slice(1))))
            return res.status(422).json({error:"invalid_capability_mapping"});
          continue;
        } catch {return res.status(503).json({error:"registry_unavailable"});}
      }
      if (!step.agentId) continue;
      try {
        const response = await registryCall(registryUrl,"GetAgentDetails",{id:step.agentId},
          registryHeaders(res.locals.owner),AbortSignal.timeout(4000));
        if (!response.ok) return res.status(response.status===404?422:503).json({error:"provider_unavailable"});
        const candidate = await response.json();
        if (!candidate.manifest?.capabilities.some((cap:{id:string;version:string}) =>
              cap.id===step.capability.id && cap.version===step.capability.version) ||
            (candidate.visibility === "deprecated" && !candidate.mine))
          return res.status(422).json({error:"provider_unavailable"});
      } catch {return res.status(503).json({error:"registry_unavailable"});}
    }
    if (!forOwner(res.locals.owner ?? "local-demo").publish(req.params.id,revision)) return res.status(409).json({error:"version_or_revision_conflict"});
    const version = JSON.parse(res.locals.draft.draft_json).version;
    return res.status(201).location(`/v1/workflows/${req.params.id}/versions/${version}`).json({version});
  });
  router.get("/:id/versions/:version/services",(req,res)=>{
    const repo=forOwner(res.locals.owner ?? "local-demo");
    return res.json({services:repo.routes(req.params.id,req.params.version)});
  });
  router.post("/:id/versions/:version/services",(req,res)=>{
    const {id,version}=req.params;
    const slug=req.body?.slug;
    if(typeof slug!=="string" || !/^[a-z][a-z0-9-]{0,47}$/.test(slug))
      return res.status(400).json({error:"invalid_service_name"});
    const repo=forOwner(res.locals.owner ?? "local-demo");
    const row=repo.version(id,version);
    if(!row) return res.status(404).json({error:"version_not_found"});
    const plan=preparePublished(JSON.parse(String(row.definition_json)),repo.version,[id]);
    if(!plan?.fields || !Object.values(plan.fields).some(fields=>fields.length))
      return res.status(422).json({error:"explicit_exports_required"});
    const created=repo.expose(id,version,slug);
    const existing=repo.service(slug);
    if(existing?.id!==id || existing.version!==version)
      return res.status(409).json({error:"service_name_taken"});
    return res.status(created?201:200).json({slug,version});
  });
  router.get("/:id/versions/:version", (req,res) => {
    const row = forOwner(res.locals.owner ?? "local-demo").version(req.params.id,req.params.version);
    if (!row) return res.status(404).json({error:"version_not_found"});
    return res.json(JSON.parse(String(row.definition_json)));
  });
  return router;
}
