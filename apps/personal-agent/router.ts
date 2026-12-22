import { ProviderCircuit } from "./provider-circuit.js";
import { preparePublished, workflowStatus } from "./application/published.js";
import { snapshot } from "./application/snapshot.js";
import { workflowRouter } from "./workflows.js";
import { articleSkills, runArticle } from "./application/article.js";
import { Router, type Response } from "express";
import { createHash, randomUUID } from "node:crypto";
import { profiles, validInput } from "../../packages/shared/contracts.js";
import { runChild, type Child } from "./orchestrator.js";

import { PersonalStore, type Job } from "./store.js";

export function personalRouter(registryUrl: string, allowedOrigins: Set<string>, store: PersonalStore = new PersonalStore(":memory:")) {
  const router = Router();
  const circuit = new ProviderCircuit();
  router.use("/workflows", workflowRouter(store.workflows,registryUrl));
  const saved = store.load();
  const jobs = new Map(saved.jobs);
  const keys = new Map(saved.keys);
  const persist = () => store.save({ jobs: [...jobs], keys: [...keys] });
  for (const job of jobs.values()) if (job.status === "running") {
    // Uzak uzman çalışmaya devam etmiş olabilir. Yeni iş göndermeyiz; tamamlanan
    // çocukları koruyup yalnız yarım kalanları belirsiz olarak işaretleriz.
    for (const child of job.children) if (["waiting", "discovering", "working"].includes(child.state)) {
      if (child.trace) {
        for (const call of [child.trace.soap, ...child.trace.attempts])
          if (call.status === "running") call.status = "unknown";
      }
      child.state = "unknown"; child.error = "personal_restarted";
    }
    const completed = job.children.filter(child => child.state === "completed").length;
    job.status = job.workflowRef ? workflowStatus(job.children) : completed === job.children.length ? "completed" : completed > 0 ? "partial" : "unknown";
    job.revision++;
  }
  persist();
  const waiting = new Map<string,Set<()=>void>>();
  const subscribers = new Map<string, Set<Response>>();
  let connections = 0;
  // Temporary inspector data for browser sessions only. Never persist it in SQLite.
  const inputs = new WeakMap<Child,unknown>();
  function browserEvent(job:Job, external:boolean) {
    if (external) return snapshot(job,true);
    return {...job, children:job.children.map(c=>({...c, stepInput:inputs.get(c)})),
      apiResponse:job.exportedFields ? snapshot(job,true) : undefined};
  }
  const publish = (job: Job) => {
    job.revision++;
    persist(); // Önce diske yazılır; sonra istemciye bildirilen revision kalıcıdır.
    if(job.status!=="running") for(const finish of waiting.get(job.id)??[]) finish();
    for (const response of subscribers.get(job.id) ?? []) {
      if (response.writableEnded || response.destroyed) { subscribers.get(job.id)?.delete(response); continue; }
      // Yavaş okuyucunun sınırsız tampon biriktirmesine izin vermeyiz; yeniden bağlanınca snapshot alır.
      if (response.locals.active && !response.locals.active()) { response.end(); continue; }
      const writable = response.write(`id: ${job.revision}\nevent: snapshot\ndata: ${JSON.stringify(browserEvent(job, Boolean(response.locals.keyId)))}\n\n`);
      if (!writable || job.status !== "running") response.end();
    }
  };
  router.post(["/jobs", "/services/:slug", "/workflows/:id/versions/:version/execute"], (req, res) => {
    const body = req.body;
    const owner = res.locals.owner ?? "local-demo";
    const keyId = res.locals.keyId;
    const rawKey = req.header("Idempotency-Key");
    if (!rawKey || !/^[\x21-\x7e]{1,128}$/.test(rawKey)) { res.status(400).json({ error: "invalid_idempotency_key" }); return; }
    const key = res.locals.owner ? JSON.stringify([owner,keyId,rawKey]) : rawKey;
    const {slug} = req.params;
    const service = typeof slug==="string";
    const route = service ? store.workflows(owner).service(slug) : req.params;
    if (!route) return res.status(404).json({error:"service_not_found"});
    const {id,version}=route;
    const workflowRef = typeof id === "string" && typeof version === "string" ? { id, version } : undefined;
    const article = !workflowRef && body?.workflow === "article-analysis";
    let publishedAt: string | undefined;
    let published: ReturnType<typeof preparePublished>;
    let skills: Child["skill"][];
    if (workflowRef) {
      const row = store.workflows(owner).version(workflowRef.id, workflowRef.version);
      if (!row) { res.status(404).json({ error: "version_not_found" }); return; }

      publishedAt = String(row.published_at).replace(" ","T")+"Z";
      published = preparePublished(JSON.parse(String(row.definition_json)),store.workflows(owner).version,[workflowRef.id]);
      if (!published) { res.status(422).json({ error: "unsupported_workflow" }); return; }
      if(published.parameters){
        const error=published.validate(body);
        if(error) return res.status(422).json({error});
      } else if(!body || Object.keys(body).some(name=>name!=="text")) return res.status(400).json({error:"invalid_job"});
      skills = published.children.map(child => child.skill);
    } else {
      if (article ? Object.keys(body).some(name => !["text", "workflow"].includes(name))
        : !body || Object.keys(body).some(name => !["text", "skills"].includes(name)) || !Array.isArray(body.skills)
        || body.skills.length < 1 || body.skills.length > Object.keys(profiles).length || new Set(body.skills).size !== body.skills.length
        || !body.skills.every((skill: unknown) => typeof skill === "string" && Object.hasOwn(profiles, skill))) {
        res.status(400).json({ error: "invalid_job" }); return;
      }
      skills = article ? [...articleSkills] : [...body.skills].sort();
    }
    const first = skills[0];
    const valid = first === "composite" || first === "dynamic"
      ? typeof body.text === "string" && body.text.trim().length > 0 && [...body.text].length <= 8000
      : validInput(profiles[first], { text: body.text });
    if (!published?.parameters && !valid) { res.status(422).json({ error: "invalid_text" }); return; }
    const reply = (job: Job, status: number) => {
      if (!workflowRef) return res.status(status).location(`/v1/jobs/${job.id}`).json(job);
      const eventsUrl = `/v1/jobs/${job.id}/events`;
      const accepted = () => res.status(status).location(eventsUrl).json({jobId:job.id,status:job.status,eventsUrl});
      if (!service || req.get("Prefer")==="respond-async") return accepted();
      const finish = () => {
        if(res.destroyed || res.writableEnded) return;
        if(res.locals.active && !res.locals.active()) return res.sendStatus(401);
        if(job.status==="running") return res.status(202).location(eventsUrl).json({jobId:job.id,status:job.status,eventsUrl});
        return res.status(job.status==="completed"?200:502).json(snapshot(job,true));
      };
      if(job.status!=="running") return finish();
      // Listen to the original job. Client disconnects never restart the workflow.
      if(connections>=20) return accepted();
      const listeners=waiting.get(job.id)??new Set<()=>void>();
      const timer=setTimeout(done,25000);
      function cleanup(){
        if(!listeners.delete(done)) return;
        clearTimeout(timer);
        connections--;
        if(!listeners.size) waiting.delete(job.id);
      }
      function done(){cleanup();finish()}
      listeners.add(done);
      waiting.set(job.id,listeners);
      connections++;
      res.once("close",cleanup);
      return;
    };
    // Metni job snapshot'ında saklamayız; idempotency karşılaştırmasında yalnız hash tutulur.
    const payload=published?.parameters
      ? Object.fromEntries(published.parameters.filter(p=>Object.hasOwn(body,p.name)).map(p=>[p.name,body[p.name]]))
      : body.text;
    const hash = createHash("sha256").update(JSON.stringify({ text:payload, skills, workflow:workflowRef ?? body.workflow })).digest("hex");
    // Süre sonu temizliği istek sırasında yapılır; arka planda sorgulama döngüsü gerekmez.
    for (const [id, job] of jobs) if (job.status !== "running" && Date.now() - Date.parse(job.createdAt) >= 86400000) {
      jobs.delete(id);
      for (const [storedKey, value] of keys) if (value.jobId === id) keys.delete(storedKey);
    }
    persist();
    const existing = keys.get(key);
    if (existing) {
      if (existing.hash !== hash) { res.status(409).json({ error: "idempotency_conflict" }); return; }
      reply(jobs.get(existing.jobId)!, 200); return;
    }
    if (jobs.size >= 100 || [...jobs.values()].filter(job => job.status === "running").length >= 8) { res.status(429).json({ error: "job_capacity" }); return; }
    const job: Job = { owner, keyId, id: randomUUID(), status: "running", revision: 0, createdAt: new Date().toISOString(), workflowRef, aliases:published?.aliases, exportedFields: published?.fields, children: published?.children ?? skills.map(skill => ({ skill, state: article && skill !== "language" ? "waiting" : "discovering" })) };
    jobs.set(job.id, job); keys.set(key, { hash, jobId: job.id });
    persist(); // Kabul yanıtından önce iş ve anahtar birlikte kalıcılaştırılır.
    reply(job, 202);
    const run = (child: Child, text: string | Record<string,unknown>, signal = AbortSignal.timeout(60000)) => {
      if (!job.keyId && job.children.includes(child))
        inputs.set(child,typeof text==="string" ? child.skill==="weather"?{city:text}:{text} : text);
      child.state = "discovering";
      return runChild(child, text, registryUrl, allowedOrigins, signal, () => publish(job), owner, publishedAt, circuit);
    };
    const execution = published ? published.start(payload, run) : article ? runArticle(job.children, body.text, run)
      : Promise.allSettled(job.children.map(child => run(child, body.text)));
    void execution.then(() => {
      const results = article ? job.children.filter(c => c.skill === "summary" || c.skill === "keywords") : job.children;
      const completed = results.filter(child => child.state === "completed").length;
      job.status = job.workflowRef ? workflowStatus(job.children) : completed === results.length ? "completed" : completed > 0 ? "partial" : job.children.some(child => child.state === "unknown") ? "unknown" : "failed";
      publish(job);
    });
  });
  router.get("/jobs/:id", (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job || (job.owner ?? "local-demo") !== (res.locals.owner ?? "local-demo") || (res.locals.keyId && job.keyId !== res.locals.keyId)) { res.status(404).json({ error: "job_not_found" }); return; }
    res.json(snapshot(job,Boolean(res.locals.keyId)));
  });
  router.get("/jobs/:id/events", (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job || (job.owner ?? "local-demo") !== (res.locals.owner ?? "local-demo") || (res.locals.keyId && job.keyId !== res.locals.keyId)) { res.status(404).json({ error: "job_not_found" }); return; }
    if (connections >= 20) { res.status(429).json({ error: "stream_capacity" }); return; }
    res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" });
    res.flushHeaders();
    // Bağlantı ne zaman açılırsa açılsın son durum gönderilir; olay geçmişine bağımlılık yoktur.
    res.write(`id: ${job.revision}\nevent: snapshot\ndata: ${JSON.stringify(browserEvent(job, Boolean(res.locals.keyId)))}\n\n`);
    if (job.status !== "running") { res.end(); return; }
    const listeners = subscribers.get(job.id) ?? new Set<Response>();
    listeners.add(res); subscribers.set(job.id, listeners); connections++;
    const heartbeat = setInterval(() => { if ((res.locals.active && !res.locals.active()) || !res.write(": heartbeat\n\n")) res.end(); }, 15000);
    res.once("close", () => {
      clearInterval(heartbeat); listeners.delete(res); connections--;
      if (!listeners.size) subscribers.delete(job.id);
    });
  });
  return router;
}
