import { registryHeaders } from "../shared/registry-access.js";
import { profiles, type Specialist } from "../shared/contracts.js";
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
  `);
  const find = db.prepare("SELECT * FROM workflows WHERE id=? AND owner_id=?");
  return (owner: string) => ({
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
    version: (id: string, version: string) => db.prepare(`SELECT definition_json,published_at FROM workflow_versions
      JOIN workflows ON workflows.id=workflow_id WHERE workflow_id=? AND owner_id=? AND version=?`).get(id,owner,version),
  });
}

export function workflowRouter(forOwner: ReturnType<typeof initializeWorkflows>, registryUrl: string) {
  const router = Router();
  router.get("/", (_req,res) => res.json({ workflows: forOwner(res.locals.owner ?? "local-demo").list() }));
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
    for (const step of definition.steps) {
      if (!step.agentId) continue;
      try {
        const response = await fetch(new URL("/v1/agents/"+step.agentId,registryUrl),{
          headers:registryHeaders(res.locals.owner),signal:AbortSignal.timeout(4000),redirect:"error"
        });
        if (!response.ok) return res.status(response.status===404?422:503).json({error:"provider_unavailable"});
        const candidate = await response.json();
        const skill = step.capability.id.slice("ifa-demo/".length) as Specialist;
        if (!step.capability.id.startsWith("ifa-demo/") || step.capability.version !== "1.0.0" ||
            !Object.hasOwn(profiles,skill) || !candidate.profiles.includes(profiles[skill]) ||
            (candidate.visibility === "deprecated" && !candidate.mine))
          return res.status(422).json({error:"provider_unavailable"});
      } catch {return res.status(503).json({error:"registry_unavailable"});}
    }
    if (!forOwner(res.locals.owner ?? "local-demo").publish(req.params.id,revision)) return res.status(409).json({error:"version_or_revision_conflict"});
    const version = JSON.parse(res.locals.draft.draft_json).version;
    return res.status(201).location(`/v1/workflows/${req.params.id}/versions/${version}`).json({version});
  });
  router.get("/:id/versions/:version", (req,res) => {
    const row = forOwner(res.locals.owner ?? "local-demo").version(req.params.id,req.params.version);
    if (!row) return res.status(404).json({error:"version_not_found"});
    return res.json(JSON.parse(String(row.definition_json)));
  });
  return router;
}
