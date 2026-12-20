const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const { detectLanguage } = require('../dist/agents/language/detect.js');
const { extractKeywords } = require('../dist/agents/keywords/extract.js');
const { mountSpecialist } = require('../dist/packages/shared/a2a.js');
const { registryRouter } = require('../dist/apps/registry/router.js');
const { personalRouter } = require('../dist/apps/personal-agent/router.js');

test('Dil: iki dil, karışık metin, tekrar ve yetersiz kanıt', () => {
  for (const [text, expected] of [['Merhaba dünya', 'tr'], ['Hello world', 'en'], ['Merhaba hello', 'und'], ['hello hello hello', 'und'], ['123 !!!', 'und'], ['https://hello.world', 'und']]) {
    assert.equal(detectLanguage(text), expected, text);
  }
});
test('Kelimeler: sıklık, stop words, unicode, URL ve sınırlar', () => {
  assert.deepEqual(extractKeywords('Robot robot ve sensör'), ['robot', 'sensör']);
  assert.deepEqual(extractKeywords('İSTANBUL İstanbul Ankara’nın'), ['istanbul', 'ankara']);
  assert.deepEqual(extractKeywords('ve the https://example.com a@b.com'), []);
  assert.equal(extractKeywords('aa bb cc dd ee ff gg hh jj kk ll mm').length, 10);
});

test('Özet: ortak sözcükler ve uzun Unicode cümle sınırı', () => {
  const { summarize } = require('../dist/agents/summary/handler.js');
  assert.equal(summarize('Bugün hava güzel. Robot sensör kullanır. Sensör ölçüm yapar. Robot çalışır.'), 'Robot sensör kullanır.');
  assert.equal(summarize('🌍'.repeat(2100)), '🌍'.repeat(1999) + '…');
});

test('İstatistik: birleşik karakterler, boşluklar ve noktalama', async () => {
  const { handler } = require('../dist/agents/statistics/handler.js');
  const count = async text => (await handler.execute({ text })).output;
  assert.deepEqual(await count('İyi! Aile 👨‍👩‍👧.'), { words: 2, sentences: 2, characters: 12 });
  assert.deepEqual(await count('...'), { words: 0, sentences: 0, characters: 3 });
});

async function serve(t, setup) {
  const app = express(); app.use(express.json({ limit: '64kb' }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  setup(app, base);
  return base;
}
async function post(url, body, headers = {}) {
  return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
}
test('HTTP: kayıt → keşif → paralel A2A → kullanıcı SSE, idempotency ve kısmi başarı', { timeout: 20000 }, async t => {
  const origins = new Set();
  for (const role of ['language', 'keywords', 'summary', 'statistics']) {
    const { handler } = require(`../dist/agents/${role}/handler.js`);
    origins.add(await serve(t, (app, base) => mountSpecialist(app, role, base, handler)));
  }
  const registry = await serve(t, app => app.use('/v1', registryRouter(origins)));
  for (const origin of origins) assert.equal((await post(`${registry}/v1/agents`, { cardUrl: `${origin}/.well-known/agent-card.json` })).status, 201);
  assert.equal((await post(`${registry}/v1/agents`, { cardUrl: 'http://example.com/.well-known/agent-card.json' })).status, 422);
  const personal = await serve(t, app => app.use('/v1', personalRouter(registry, origins)));
  const body = { text: 'Merhaba dünya robot robot ve sensör', skills: ['language', 'keywords', 'summary', 'statistics'] };
  const created = await post(`${personal}/v1/jobs`, body, { 'Idempotency-Key': 'first' });
  assert.equal(created.status, 202);
  const job = await created.json();
  const response = await fetch(`${personal}/v1/jobs/${job.id}/events`, { signal: AbortSignal.timeout(10000) });
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  const events = (await response.text()).split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)));
  const final = events.at(-1);
  assert.equal(final.status, 'completed', JSON.stringify(final));
  assert.equal(final.children.find(c => c.skill === 'language').output.output.language, 'tr');
  assert.equal(final.children.find(c => c.skill === 'keywords').output.output.keywords[0], 'robot');
  assert.equal(final.children.find(c => c.skill === 'summary').output.output.summary, body.text);
  assert.deepEqual(final.children.find(c => c.skill === 'statistics').output.output,
    { words: 6, sentences: 1, characters: body.text.length });
  const repeated = await post(`${personal}/v1/jobs`, body, { 'Idempotency-Key': 'first' });
  assert.equal(repeated.status, 200); assert.equal((await repeated.json()).id, job.id);
  assert.equal((await post(`${personal}/v1/jobs`, { ...body, text: 'different' }, { 'Idempotency-Key': 'first' })).status, 409);
  // Yalnız dil sağlayıcısı görünür: diğer işin hatası başarılı sonucu kaybettirmemeli.
  const partial = await serve(t, app => app.use('/v1', personalRouter(registry, new Set([[...origins][0]]))));
  const partialJob = await (await post(`${partial}/v1/jobs`, body, { 'Idempotency-Key': 'partial' })).json();
  const stream = await fetch(`${partial}/v1/jobs/${partialJob.id}/events`, { signal: AbortSignal.timeout(10000) });
  const snapshots = (await stream.text()).split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)));
  assert.equal(snapshots.at(-1).status, 'partial');
  const language=snapshots.at(-1).children.find(c=>c.skill==='language');
  assert.deepEqual(language.stepInput,{text:body.text});
  assert.ok(language.trace.soap.startedAt<=language.trace.soap.endedAt);
  assert.ok(language.trace.soap.endedAt<=language.trace.attempts[0].startedAt);
  assert.ok(language.trace.attempts[0].startedAt<=language.trace.attempts[0].endedAt);
  const stored=await (await fetch(personal+'/v1/jobs/'+job.id)).json();
  assert.ok(stored.children.every(child=>!Object.hasOwn(child,'stepInput')));
});

test('SQLite: Personal iş/anahtar geri yükleme ve yarım işi tekrar göndermeme', async t => {
  const { mkdtempSync, rmSync } = require('node:fs');
  const { tmpdir } = require('node:os');
  const { join } = require('node:path');
  const { createHash } = require('node:crypto');
  const { PersonalStore } = require('../dist/apps/personal-agent/store.js');
  const dir = mkdtempSync(join(tmpdir(), 'ifa-personal-'));
  const path = join(dir, 'jobs.sqlite');
  const body = { text: 'Merhaba dünya', skills: ['language'] };
  const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  let store = new PersonalStore(path);
  const completed = { id: 'done', status: 'completed', revision: 3, createdAt: new Date().toISOString(), children: [{ skill: 'language', state: 'completed', output: { profile: 'ifa-demo/language', mode: 'deterministic', output: { language: 'tr' } } }] };
  store.save({ jobs: [['done', completed], ['pending', { ...completed, id: 'pending', status: 'running', children: [{ skill: 'language', state: 'working' }] }]], keys: [['repeat', { hash, jobId: 'done' }]] });
  store.close();
  store = new PersonalStore(path);
  const personal = await serve(t, app => app.use('/v1', personalRouter('http://127.0.0.1:1', new Set(), store)));
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const restored = await (await fetch(`${personal}/v1/jobs/done`)).json();
  assert.deepEqual(restored, completed);
  const pending = await (await fetch(`${personal}/v1/jobs/pending`)).json();
  assert.equal(pending.status, 'unknown');
  assert.equal(pending.children[0].error, 'personal_restarted');
  const duplicate = await post(`${personal}/v1/jobs`, body, { 'Idempotency-Key': 'repeat' });
  assert.equal(duplicate.status, 200); assert.equal((await duplicate.json()).id, 'done');
  assert.equal(store.load().jobs.length, 2);
});

test('SQLite: uzman sonucu kalıcı; aktif görev yeniden açılınca kesildi olarak işaretlenir', async () => {
  const { mkdtempSync, rmSync } = require('node:fs');
  const { tmpdir } = require('node:os');
  const { join } = require('node:path');
  const { SqliteTaskStore } = require('../dist/packages/shared/task-store.js');
  const { Task, TaskState } = require('@a2a-js/sdk');
  const dir = mkdtempSync(join(tmpdir(), 'ifa-task-'));
  const path = join(dir, 'tasks.sqlite');
  let store = new SqliteTaskStore(path);
  const context = { tenant: 'local', user: { userName: 'demo' } };
  try {
    const done = Task.fromJSON({ id: 'done', contextId: 'context', status: { state: TaskState.TASK_STATE_COMPLETED }, artifacts: [{ artifactId: 'result', parts: [{ mediaType: 'application/json', data: { value: 'saved' } }] }] });
    await store.save(done, context);
    await store.save(Task.fromJSON({ id: 'working', status: { state: TaskState.TASK_STATE_WORKING } }), context);
    store.close(); store = new SqliteTaskStore(path);
    assert.deepEqual(Task.toJSON(await store.load('done', context)), Task.toJSON(done));
    const interrupted = await store.load('working', context);
    assert.equal(interrupted.status.state, TaskState.TASK_STATE_FAILED);
    assert.equal(interrupted.metadata.recoveryReason, 'executor_restarted');
    assert.equal(await store.load('done', { tenant: 'other', user: { userName: 'demo' } }), undefined);
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('Registry SQLite: yeniden açılma, kimlik koruma ve kaldırılan ağ izni', async t => {
  const { mkdtempSync, rmSync } = require('node:fs');
  const { tmpdir } = require('node:os');
  const { join } = require('node:path');
  const { RegistryStore } = require('../dist/apps/registry/store.js');
  const dir = mkdtempSync(join(tmpdir(), 'ifa-registry-'));
  const path = join(dir, 'registry.sqlite');
  let store = new RegistryStore(path);
  const agent = await serve(t, (app, base) => mountSpecialist(app, 'language', base, require('../dist/agents/language/handler.js').handler));
  const allowed = new Set([agent]);
  const registry = await serve(t, app => app.use('/v1', registryRouter(allowed, store)));
  const body = { cardUrl: `${agent}/.well-known/agent-card.json` };
  const first = await post(`${registry}/v1/agents`, body);
  assert.equal(first.status, 201);
  const original = await first.json();
  store.close(); store = new RegistryStore(path);
  const restored = await serve(t, app => app.use('/v1', registryRouter(allowed, store)));
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const discovery = await (await fetch(`${restored}/v1/agents?profile=ifa-demo/language`)).json();
  assert.equal(discovery.storage, 'sqlite'); assert.deepEqual(discovery.agents, [original]);
  const duplicate = await post(`${restored}/v1/agents`, body);
  assert.equal(duplicate.status, 200); assert.equal((await duplicate.json()).id, original.id);
  assert.equal(store.list().length, 1);
  allowed.clear();
  assert.deepEqual((await (await fetch(`${restored}/v1/agents`)).json()).agents, []);
  assert.equal((await fetch(`${restored}/v1/agents/${original.id}`)).status, 404);
  assert.equal(store.list().length, 1); // İzin değişimi veriyi silmez, yalnız görünürlüğü kısıtlar.
});

test('Registry HTTP: generic manifest kaydı, yeni profil keşfi ve legacy geriye uyumu', async t => {
  const { RegistryStore } = require('../dist/apps/registry/store.js');
  const store = new RegistryStore(':memory:'); t.after(() => store.close());
  const manifest = structuredClone(require('../examples/manifests/text-length.json'));
  const agent = await serve(t, (app, base) => {
    app.get('/.well-known/agent-card.json', (_req, res) => res.json({ name: 'Independent text length', skills: [{id:'text-length'}], capabilities: {streaming:true}, supportedInterfaces:[{url:`${base}/a2a`,protocolBinding:'JSONRPC',protocolVersion:'1.0'}] }));
    app.get('/ifa/capabilities.json', (_req,res) => res.json(manifest));
  });
  const registry = await serve(t, app => app.use('/v1', registryRouter(new Set([agent]), store)));
  const body = {cardUrl:`${agent}/.well-known/agent-card.json`,manifestUrl:`${agent}/ifa/capabilities.json`};
  const registered = await post(`${registry}/v1/agents`,body); assert.equal(registered.status,201);
  const saved = await registered.json(); assert.equal(saved.manifest.capabilities[0].id,'team-example/text-length');
  const found = await (await fetch(`${registry}/v1/agents?profile=team-example%2Ftext-length`)).json();
  assert.equal(found.agents[0].id,saved.id);
  const badOrigin = await post(`${registry}/v1/agents`,{...body,manifestUrl:'http://example.com/ifa/capabilities.json'}); assert.equal(badOrigin.status,422);
  manifest.capabilities[0].description = 'changed';
  assert.equal((await post(`${registry}/v1/agents`,body)).status,409);
  manifest.capabilities[0].inputSchema.properties.text.pattern='.*';
  const badSchema = await post(`${registry}/v1/agents`,body); assert.equal(badSchema.status,422); assert.equal((await badSchema.json()).error,'unsupported_field');
  assert.equal(store.get(saved.id).manifest.capabilities[0].description,saved.manifest.capabilities[0].description);
});

test('Workflow: taslak revizyonu, sürüm çakışması ve kalıcı sürümler', async t => {
  const { PersonalStore } = require('../dist/apps/personal-agent/store.js');
  const { mkdtempSync, rmSync } = require('node:fs');
  const dir = mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'ifa-workflow-'));
  const path = dir + '/db.sqlite';
  let store = new PersonalStore(path);
  t.after(() => { store.close(); rmSync(dir, {recursive:true,force:true}); });
  const base = await serve(t, app=>app.use('/v1', personalRouter('http://localhost',new Set(),store)))+'/v1/workflows';
  const original = require('../examples/workflows/article-analysis.json');
  assert.equal((await post(base,{...original,steps:[]})).status,422);
  const created = await post(base,original);
  assert.equal(created.status,201);
  const {id,revision} = await created.json();
  const url = base+'/'+id;
  assert.equal((await (await fetch(base)).json()).workflows[0].id,id);
  assert.equal((await post(url+'/versions',{revision})).status,201);
  assert.equal((await post(url+'/versions',{revision})).status,409);
  const next = {...original,title:'Yeni taslak',version:'1.1.0'};
  const update = definition=>fetch(url,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({revision,definition})});
  assert.equal((await update({...next,steps:[]})).status,422);
  assert.equal((await update(next)).status,200);
  assert.equal((await update(original)).status,409);
  assert.equal((await post(url+'/versions',{revision})).status,409);
  assert.equal((await post(url+'/versions',{revision:2})).status,201);
  assert.deepEqual(await (await fetch(url+'/versions/1.0.0')).json(),original);
  assert.equal((await (await fetch(url)).json()).versions.length,2);
  store.close();
  store = new PersonalStore(path);
  assert.deepEqual(JSON.parse(store.workflows("local-demo").find(id).draft_json),next);
  assert.deepEqual(JSON.parse(store.workflows("local-demo").version(id,'1.0.0').definition_json),original);
});

test('Yayımlanan sürüm: 202 → tek SSE akışı, sabit sürüm ve idempotency', async t => {
  const {handler} = require('../dist/agents/summary/handler.js');
  const origin = await serve(t,(app,base)=>mountSpecialist(app,'summary',base,handler));
  const origins = new Set([origin]);
  const registry = await serve(t,app=>app.use('/v1',registryRouter(origins)));
  await post(registry+'/v1/agents',{cardUrl:origin+'/.well-known/agent-card.json'});
  const base = await serve(t,app=>app.use('/v1',personalRouter(registry,origins)));
  const definition = structuredClone(require('../examples/workflows/article-analysis.json'));
  const summary = definition.steps[1];
  summary.input.text = {source:'input',pointer:'/text'};
  definition.steps = [summary,{...summary,id:'again',input:{text:{source:'step',step:'summary',pointer:'/summary'}}}];
  const {id} = await (await post(base+'/v1/workflows',definition)).json();
  const url = base+'/v1/workflows/'+id;
  const execute = url+'/versions/1.0.0/execute';
  const body = {text:'Bugün hava güzel.'};
  const headers = {'Idempotency-Key':'versioned'};
  assert.equal((await post(execute,body,headers)).status,404);
  assert.equal((await post(url+'/versions',{revision:1})).status,201);
  definition.steps.pop();
  definition.version='2.0.0';
  assert.equal((await fetch(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:1,definition})})).status,200);
  assert.equal((await post(url+'/versions',{revision:2})).status,201);
  const accepted = await post(execute,body,headers);
  assert.equal(accepted.status,202);
  const {jobId,eventsUrl} = await accepted.json();
  assert.equal(eventsUrl,'/v1/jobs/'+jobId+'/events');
  assert.equal(accepted.headers.get('location'),eventsUrl);
  const stream = await fetch(base+eventsUrl,{signal:AbortSignal.timeout(8000)});
  assert.match(stream.headers.get('content-type'),/text\/event-stream/);
  const events = (await stream.text()).split('\n').filter(s=>s.startsWith('data: ')).map(s=>JSON.parse(s.slice(6)));
  const final = events.at(-1);
  assert.equal(final.status,'completed',JSON.stringify(final));
  assert.deepEqual(final.workflowRef,{id,version:'1.0.0'});
  assert.deepEqual(final.children.map(c=>c.stepId),['summary','again']);
  assert.equal(final.children[1].output.output.summary,body.text);
  assert.equal((await (await post(execute,body,headers)).json()).jobId,jobId);
  assert.equal((await post(url+'/versions/2.0.0/execute',body,headers)).status,409);
});

test('Oturum, hesap izolasyonu, anahtar kapsamı ve SSE', async t=>{
  const {PersonalStore}=require('../dist/apps/personal-agent/store.js');
  const {mountAuth}=require('../dist/apps/personal-agent/auth.js');
  const store=new PersonalStore(':memory:');
  t.after(()=>store.close());
  const base=await serve(t,app=>{
    mountAuth(app,store.auth);
    app.use('/v1',personalRouter('http://127.0.0.1:1',new Set(),store));
  })+'/v1';
  const web={'X-IFA-Client':'web'};
  const credentials={name:'alice',password:require('node:crypto').randomUUID()};
  const session=async(name,path='register')=>{
    const r=await post(base+'/auth/'+path,{...credentials,name},web);
    assert.ok(r.ok,String(r.status));
    assert.match(r.headers.get('set-cookie'),/HttpOnly/);
    return {...web,cookie:r.headers.get('set-cookie').split(';')[0]};
  };
  const a=await session('alice'), b=await session('bob');
  const workflows=base+'/workflows';
  assert.equal((await fetch(workflows)).status,401);
  assert.equal((await post(base+'/auth/keys',{}, {cookie:a.cookie})).status,403);
  const {id}=await (await post(workflows,require('../examples/workflows/article-analysis.json'),a)).json();
  const url=workflows+'/'+id;
  assert.equal((await fetch(url,{headers:b})).status,404);
  assert.equal((await post(url+'/versions',{revision:1},a)).status,201);
  const execute=url+'/versions/1.0.0/execute';
  const body={text:'The weather is beautiful.'};
  const idem={'Idempotency-Key':'repeat'};
  assert.equal((await post(execute,body,{...b,...idem})).status,404);
  const issue=async()=> (await post(base+'/auth/keys',{},a)).json();
  const first=await issue(), second=await issue();
  const bearer=key=>({Authorization:'Bearer '+key.token,...idem});
  assert.equal((await fetch(workflows,{headers:bearer(first)})).status,403);
  const r=await post(execute,body,bearer(first));
  assert.equal(r.status,202);
  const {eventsUrl,jobId}=await r.json();
  for(const headers of [b,bearer(second)]) assert.equal((await fetch(base.slice(0,-3)+eventsUrl,{headers})).status,404);
  assert.equal((await fetch(base+'/jobs/'+jobId,{headers:b})).status,404);
  const stream=await fetch(base.slice(0,-3)+eventsUrl,{headers:bearer(first),signal:AbortSignal.timeout(5000)});
  assert.match(await stream.text(),/event: snapshot/);
  assert.equal((await fetch(base+'/auth/keys/'+first.id,{method:'DELETE',headers:b})).status,404);
  assert.equal((await fetch(base+'/auth/keys/'+first.id,{method:'DELETE',headers:a})).status,204);
  assert.equal((await post(execute,body,bearer(first))).status,401);
  assert.equal((await post(base+'/auth/logout',{},a)).status,204);
  assert.equal((await fetch(url,{headers:a})).status,401);
  assert.equal((await fetch(url,{headers:await session('alice','login')})).status,200);
});

test('Geçiş: dinamik seçim, sabit sürüm, süre sonu ve hesap izolasyonu',async t=>{
  const {registryHeaders,graceMs}=require('../dist/packages/shared/registry-access.js');
  const {RegistryStore}=require('../dist/apps/registry/store.js');
  const {runChild}=require('../dist/apps/personal-agent/orchestrator.js');
  const {handler}=require('../dist/agents/keywords/handler.js');
  const previous=process.env.REGISTRY_TOKEN;
  process.env.REGISTRY_TOKEN=require('node:crypto').randomUUID();
  const store=new RegistryStore(':memory:');
  t.after(()=>{store.close();if(previous===undefined) delete process.env.REGISTRY_TOKEN; else process.env.REGISTRY_TOKEN=previous});
  const origins=new Set();
  for(let i=0;i<2;i++) origins.add(await serve(t,(app,base)=>mountSpecialist(app,'keywords',base,handler)));
  const registry=await serve(t,app=>app.use('/v1',registryRouter(origins,store)));
  const url=registry+'/v1/agents';
  const entries=[];
  for(const origin of origins){
    const body={cardUrl:origin+'/.well-known/agent-card.json'};
    const r=await post(url,body,registryHeaders('alice'));
    assert.equal(r.status,201);
    entries.push(await r.json());
    assert.equal((await post(url,body,registryHeaders('bob'))).status,409);
  }
  const [a,b]=entries.sort((a,b)=>a.id.localeCompare(b.id));
  const change=(owner,visibility)=>fetch(url+'/'+a.id,{method:'PATCH',headers:{...registryHeaders(owner),'Content-Type':'application/json'},body:JSON.stringify({visibility})});
  const run=async(owner,agentId,date)=>{
    const child={skill:'keywords',state:'waiting',agentId};
    await runChild(child,'robot robot',registry,origins,AbortSignal.timeout(5000),()=>{},owner,date);
    return child;
  };
  const prior=new Date(Date.now()-5000).toISOString();
  assert.equal((await run('bob')).selectedAgent.id,a.id);
  assert.equal((await change('bob','private')).status,404);
  const transition=await (await change('alice','private')).json();
  assert.equal(transition.visibility,'deprecated');
  const {PersonalStore}=require('../dist/apps/personal-agent/store.js');
  const personal=new PersonalStore(':memory:');
  t.after(()=>personal.close());
  const base=await serve(t,app=>{
    app.use((_req,res,next)=>{res.locals.owner='bob';next()});
    app.use('/v1',personalRouter(registry,origins,personal));
  });
  const definition=structuredClone(require('../examples/workflows/article-analysis.json'));
  definition.steps=[{...definition.steps[2],input:definition.steps[0].input,agentId:a.id}];
  const draft=await (await post(base+'/v1/workflows',definition)).json();
  assert.equal((await post(base+'/v1/workflows/'+draft.id+'/versions',{revision:1})).status,422);
  assert.equal(personal.workflows('bob').publish(draft.id,1),1);
  assert.equal(personal.workflows('bob').pins()[0].agentId,a.id);
  assert.equal(personal.workflows('alice').pins().length,0);
  assert.equal((await (await change('alice','private')).json()).privateAt,transition.privateAt);
  assert.equal((await run('bob',undefined,prior)).selectedAgent.id,b.id);
  assert.equal((await run('bob',a.id,prior)).state,'completed');
  assert.equal((await run('bob',a.id,new Date(transition.privateAt-graceMs+1).toISOString())).error,'no_provider');
  assert.equal((await (await change('alice','public')).json()).visibility,'public');
  store.change(a.id,'alice',Date.now()-1);
  assert.equal((await run('bob',a.id,prior)).error,'no_provider');
  assert.equal((await run('alice',a.id,prior)).state,'completed');
  assert.equal((await fetch(url+'/'+a.id,{headers:{'x-ifa-owner':'alice'}})).status,404);
  assert.equal((await (await fetch(url,{headers:registryHeaders('bob')})).json()).agents.length,1);
});

test('API anahtarıyla SSE yalnız seçilen sonucu verir, içerideki metin sonraki adıma ulaşır',async t=>{
  const {PersonalStore}=require('../dist/apps/personal-agent/store.js');
  const {mountAuth}=require('../dist/apps/personal-agent/auth.js');
  const store=new PersonalStore(':memory:');
  t.after(()=>store.close());
  const origins=new Set();
  for(const role of ['summary','statistics']){
    const {handler}=require('../dist/agents/'+role+'/handler.js');
    origins.add(await serve(t,(app,base)=>mountSpecialist(app,role,base,handler)));
  }
  const registry=await serve(t,app=>app.use('/v1',registryRouter(origins)));
  for(const origin of origins) await post(registry+'/v1/agents',{cardUrl:origin+'/.well-known/agent-card.json'});
  const base=await serve(t,app=>{
    mountAuth(app,store.auth);
    app.use('/v1',personalRouter(registry,origins,store));
  });
  const headers={'X-IFA-Client':'web'};
  const login=await post(base+'/v1/auth/register',{name:'reader',password:require('node:crypto').randomUUID()},headers);
  headers.cookie=login.headers.get('set-cookie').split(';')[0];
  const {token}=await (await post(base+'/v1/auth/keys',{},headers)).json();
  const api={Authorization:'Bearer '+token,'Idempotency-Key':'outputs'};
  const def=structuredClone(require('../examples/workflows/article-analysis.json'));
  const first={...def.steps[1],input:def.steps[0].input,exports:[]};
  const last={...first,id:'count',capability:{id:'ifa-demo/statistics',version:'1.0.0'},
    input:{text:{source:'step',step:'summary',pointer:'/summary'}},outputs:['/words','/characters'],exports:['/words']};
  def.steps=[first,last];
  const url=base+'/v1/workflows';
  const saved=await (await post(url,def,headers)).json();
  assert.equal((await post(url+'/'+saved.id+'/versions',{revision:1},headers)).status,201);
  const job=await (await post(url+'/'+saved.id+'/versions/1.0.0/execute',{text:'Gizli örnek metin.'},api)).json();
  for(let connection=0;connection<2;connection++){
    const stream=await fetch(base+job.eventsUrl,{headers:api,signal:AbortSignal.timeout(5000)});
    const wire=await stream.text();
    assert.doesNotMatch(wire,/Gizli|children|selectedAgent|summary|characters|keyId|owner/);
    const frames=wire.split('\n').filter(line=>line.startsWith('data: ')).map(line=>JSON.parse(line.slice(6)));
    assert.deepEqual(frames.at(-1).result,{count:{words:3}});
  }
  const internal=await (await fetch(base+'/v1/jobs/'+job.jobId,{headers})).json();
  assert.equal(internal.children[0].output.output.summary,'Gizli örnek metin.');
});

test('Personal resolves private versioned agents, enforces exports and blocks recursive references', async t=>{
  const store = new (require('../dist/apps/personal-agent/store.js').PersonalStore)(':memory:'); t.after(()=>store.close());
  const url = await serve(t, app=>app.use('/v1', personalRouter('http://localhost',new Set(),store)))+'/v1/workflows';
  const base=structuredClone(require('../examples/workflows/article-analysis.json'));
  const summary={...base.steps[1],input:base.steps[0].input,exports:['/summary']};
  const save=async steps=>(await (await post(url,{...base,steps})).json()).id;
  const publish=(id,revision=1)=>post(url+'/'+id+'/versions',{revision});
  const a=await save([summary]);
  assert.equal((await publish(a)).status,201);
  const ref=id=>({...summary,capability:{id:'workflow/'+id,version:'1.0.0'}});
  const b=await save([ref(a)]);
  assert.equal((await publish(b)).status,201);
  const repo=store.workflows('local-demo');
  const def={...base,steps:[ref(b)]};
  const {preparePublished}=require('../dist/apps/personal-agent/application/published.js');
  assert.equal(preparePublished(def,store.workflows('other').version),undefined);
  assert.equal(preparePublished(def,repo.version,[a]),undefined);
  repo.update(a,1,base.title,JSON.stringify({...def,version:'2.0.0'}));
  assert.equal((await publish(a,2)).status,422);
  assert.equal((await publish(await save([{...ref(a),outputs:['/text'],exports:['/text']}]))).status,422);
  const plan=preparePublished(def,repo.version);
  await plan.start('Merhaba',async (child,text)=>{
    child.output={mode:'fixture',output:{summary:text,hidden:'internal'}};
    child.state='completed';
  });
  assert.deepEqual({...plan.children[0].output.output},{summary:'Merhaba'});
  assert.equal((await (await fetch(url+'/agents')).json()).agents.length,2);
});

test('Dinamik sağlayıcı kesin hatada değişir, sabit veya belirsiz görev yeniden gönderilmez',async t=>{
  const {runChild}=require('../dist/apps/personal-agent/orchestrator.js');
  const {handler}=require('../dist/agents/keywords/handler.js');
  const {profiles}=require('../dist/packages/shared/contracts.js');
  const calls=[];
  const failing=await serve(t,(app,url)=>mountSpecialist(app,'keywords',url,{
    mode:handler.mode,async execute(){calls.push('first');throw Error('offline')}
  }));
  const backup=await serve(t,(app,url)=>mountSpecialist(app,'keywords',url,{
    mode:handler.mode,async execute(input){calls.push('backup');return handler.execute(input)}
  }));
  const dropped=await serve(t,app=>app.post('/a2a',req=>{calls.push('dropped');req.socket.destroy()}));
  const server=require('node:net').createServer().listen(0,'127.0.0.1');
  await once(server,'listening');
  const offline='http://127.0.0.1:'+server.address().port;
  await new Promise(resolve=>server.close(resolve));
  let primary=failing;
  const {soapReply}=require('../dist/packages/shared/registry-soap.js');
  const registry=await serve(t,app=>app.post('/v1/soap',(_,res)=>res.type('text/xml').send(soapReply('DiscoverAgents',200,{
    agents:[primary,backup].map((url,i)=>({id:String(i),name:'Agent '+i,manifest:require('../dist/packages/shared/invocation.js').builtinManifest('keywords',handler.mode),profiles:[profiles.keywords],endpoint:url+'/a2a'}))
  }))));
  const {ProviderCircuit}=require('../dist/apps/personal-agent/provider-circuit.js');
  let now=0;
  const circuit=new ProviderCircuit(()=>now);
  async function run(agentId){
    calls.length=0;
    const child={skill:'keywords',state:'discovering',agentId};
    await runChild(child,'Robot robot',registry,new Set([primary,backup]),AbortSignal.timeout(5000),()=>{},undefined,undefined,circuit);
    return child;
  }
  const result=await run();
  assert.equal(result.state,'completed');
  assert.equal(result.selectedAgent.id,'1');
  assert.match(result.selectionReason,/Agent 0/);
  assert.equal(result.trace.soap.candidates,2);
  assert.deepEqual(result.trace.attempts.map(a=>[a.agent,a.status]),[
    ['Agent 0','failed'], ['Agent 1','completed']
  ]);
  for (const call of [result.trace.soap,...result.trace.attempts]) assert.ok(call.ms>=0);
  assert.equal(result.trace.grpcReported,undefined);
  assert.equal(result.error,undefined);
  assert.deepEqual(calls,['first','backup']);
  assert.equal((await run('0')).state,'failed');
  assert.deepEqual(calls,['first']);
  primary=dropped;
  assert.equal((await run()).state,'unknown');
  assert.deepEqual(calls,['dropped']);
  primary=offline;
  assert.equal((await run()).state,'completed');
  assert.deepEqual(calls,['backup']);
  primary=failing;
  await run();
  assert.deepEqual(calls,['first','backup']);
  now=59999;
  assert.match((await run()).selectionReason,/atlandı/);
  assert.deepEqual(calls,['backup']);
  await run('0');
  assert.deepEqual(calls,['first']);
  now=60000;
  await run();
  assert.deepEqual(calls,['first','backup']);
  await run();
  assert.deepEqual(calls,['backup']);
});

test('Devre açılınca geç yanıtlar yok sayılır ve tek yoklama başarıyla devreyi kapatır',()=>{
  const {ProviderCircuit}=require('../dist/apps/personal-agent/provider-circuit.js');
  let now=1;
  const circuit=new ProviderCircuit(()=>now);
  const late=circuit.acquire('a');
  for(let i=0;i<3;i++) circuit.acquire('a')('failure');
  late('success');
  assert.equal(circuit.acquire('a'),undefined);
  circuit.acquire('b')('success');
  now+=60000;
  const probe=circuit.acquire('a');
  assert.equal(circuit.acquire('a'),undefined);
  probe('success');
  for(let i=0;i<2;i++) circuit.acquire('a')('failure');
  circuit.acquire('a')('success');
  circuit.acquire('a')('failure');
  assert.equal(typeof circuit.acquire('a'),'function');
});

test('Named service and SDK return only exports, preserve version, isolate accounts and resume SSE',async t=>{
  const {PersonalStore}=require('../dist/apps/personal-agent/store.js');
  const {mountAuth}=require('../dist/apps/personal-agent/auth.js');
  const {IfaClient}=await import('../packages/sdk/index.js');
  const store=new PersonalStore(':memory:');
  t.after(()=>store.close());
  let runs=0;
  const handler=require('../dist/agents/statistics/handler.js').handler;
  const origin=await serve(t,(app,url)=>mountSpecialist(app,'statistics',url,{
    mode:handler.mode,async execute(data){runs++;return handler.execute(data)}
  }));
  const origins=new Set([origin]);
  const registry=await serve(t,app=>app.use('/v1',registryRouter(origins)));
  await post(registry+'/v1/agents',{cardUrl:origin+'/.well-known/agent-card.json'});
  const base=await serve(t,app=>{
    mountAuth(app,store.auth);
    app.use('/v1',personalRouter(registry,origins,store));
  });
  async function account(name){
    const headers={'X-IFA-Client':'web'};
    const login=await post(base+'/v1/auth/register',{name,password:crypto.randomUUID()},headers);
    headers.cookie=login.headers.get('set-cookie').split(';')[0];
    const {token,id}=await (await post(base+'/v1/auth/keys',{},headers)).json();
    return {headers,token,id,client:new IfaClient({apiKey:token,baseUrl:base})};
  }
  const {headers,client,token,id}=await account('builder');
  const def=structuredClone(require('../examples/workflows/article-analysis.json'));
  def.steps=[{...def.steps[0],id:'count',capability:{id:'ifa-demo/statistics',version:'1.0.0'},outputs:['/words','/characters'],exports:['/words']}];
  async function publish(){
    const saved=await (await post(base+'/v1/workflows',def,headers)).json();
    const path=base+'/v1/workflows/'+saved.id+'/versions';
    assert.equal((await post(path,{revision:1},headers)).status,201);
    return path+'/1.0.0/services';
  }
  const path=await publish();
  assert.equal((await post(path,{slug:'count'},headers)).status,201);
  assert.equal((await post(path,{slug:'count'},headers)).status,200);
  assert.equal((await post(await publish(),{slug:'count'},headers)).status,409);
  delete def.steps[0].exports;
  assert.equal((await post(await publish(),{slug:'legacy'},headers)).status,422);
  const expected={count:{words:2}};
  const key={idempotencyKey:'one'};
  const results=await Promise.all([client.run('count','iki kelime',key),client.run('count','iki kelime',key)]);
  assert.deepEqual(results,[expected,expected]);
  assert.equal(runs,1);
  const previousOrigin=process.env.IFA_BASE_URL;
  try {
    process.env.IFA_BASE_URL=base;
    const configured=new IfaClient({apiKey:token});
    assert.deepEqual(await configured.run('count','üç farklı kelime'),{count:{words:3}});
    assert.deepEqual(await configured.run('count','tek'),{count:{words:1}});
    assert.equal(runs,3);
  } finally {
    if(previousOrigin===undefined) delete process.env.IFA_BASE_URL;
    else process.env.IFA_BASE_URL=previousOrigin;
  }
  await assert.rejects(client.run('count','different',key),{status:409});
  const frames=await Array.fromAsync(client.stream('count','iki kelime'));
  assert.deepEqual(frames.at(-1).result,expected);
  assert.deepEqual((await Array.fromAsync(client.events(frames.at(-1).id))).at(-1).result,expected);
  const raw=await post(base+'/v1/services/count',{text:'iki kelime'},{Authorization:'Bearer '+token,'Idempotency-Key':'raw'});
  assert.equal(raw.status,200);
  assert.deepEqual((await raw.json()).result,expected);
  def.parameters=[{name:'city',type:'string',required:true},{name:'days',type:'number',required:true},{name:'includeWind',type:'boolean',required:false}];
  const input=Object.fromEntries(def.parameters.map(p=>[p.name,{source:'input',pointer:'/'+p.name}]));
  def.steps[0]={...def.steps[0],input,exports:['/characters'],aliases:{'/characters':'size'}};
  assert.equal((await post(await publish(),{slug:'typed'},headers)).status,201);
  const args={city:'Ankara',days:0,includeWind:false};
  const typedKey={idempotencyKey:'typed-call'};
  const before=runs;
  for(const invalid of [{days:3},{...args,days:'3'},{...args,extra:true},{...args,includeWind:1}]){
    await assert.rejects(client.run('typed',invalid),{status:422});
  }
  assert.equal(runs,before);
  const typedResult={count:{size:JSON.stringify(args).length}};
  assert.deepEqual(await client.run('typed',args,typedKey),typedResult);
  assert.deepEqual(await client.run('typed',{days:0,city:'Ankara',includeWind:false},typedKey),typedResult);
  assert.equal(runs,before+1);
  await assert.rejects(client.run('typed',{...args,days:3},typedKey),{status:409});
  const minimal={city:'Ankara',days:1};
  const typedFrames=await Array.fromAsync(client.stream('typed',minimal));
  assert.deepEqual(typedFrames.at(-1).result,{count:{size:JSON.stringify(minimal).length}});
  const other=await account('reader');
  await assert.rejects(other.client.run('count','text'),{status:404});
  await fetch(base+'/v1/auth/keys/'+id,{method:'DELETE',headers});
  await assert.rejects(client.run('count','text'),{status:401});
});

test('Registry manifesti → editör → yayın → SDK, özel yetenek sürümü ve sayısal sonuç',async t=>{
  const {PersonalStore}=require('../dist/apps/personal-agent/store.js');
  const {mountAuth}=require('../dist/apps/personal-agent/auth.js');
  const {IfaClient}=await import('../packages/sdk/index.js');
  const {mathApp}=await import('../agents/math/server.mjs');
  const {encode,decode,parametersFor}=require('tsx/cjs/api').require('../apps/web/src/flow.ts',__filename);
  const store=new PersonalStore(':memory:');
  t.after(()=>store.close());
  const origin=await serve(t,(app,url)=>app.use(mathApp(url)));
  const origins=new Set([origin]);
  const registry=await serve(t,app=>app.use('/v1',registryRouter(origins)));
  const savedAgent=await (await post(registry+'/v1/agents',{cardUrl:origin+'/.well-known/agent-card.json'})).json();
  const cap=savedAgent.manifest.capabilities[0];
  const params=parametersFor(cap);
  assert.deepEqual(params.map(f=>f.type),['number','number']);
  const def=encode([{id:'total',skill:'dynamic',capability:cap,bindings:[0,1],from:'',exports:['/sum']}],
    'Hesap','1.0.0','demo/calc',params);
  assert.deepEqual(decode(def,[],[cap])[0].capability,cap);
  const base=await serve(t,app=>{
    mountAuth(app,store.auth);
    app.use('/v1',personalRouter(registry,origins,store));
  });
  const headers={'X-IFA-Client':'web'};
  const login=await post(base+'/v1/auth/register',{name:'mathbuilder',password:crypto.randomUUID()},headers);
  headers.cookie=login.headers.get('set-cookie').split(';')[0];
  const {token}=await (await post(base+'/v1/auth/keys',{},headers)).json();
  const client=new IfaClient({apiKey:token,baseUrl:base});
  async function publish(definition,status){
    const saved=await (await post(base+'/v1/workflows',definition,headers)).json();
    const path=base+'/v1/workflows/'+saved.id+'/versions';
    const result=await post(path,{revision:1},headers);
    assert.equal(result.status,status,await result.text());
    return path+'/1.0.0/services';
  }
  const path=await publish(def,201);
  assert.equal((await post(path,{slug:'calc'},headers)).status,201);
  assert.deepEqual(await client.run('calc',{a:7,b:5}),{total:{sum:12}});
  assert.deepEqual(await client.run('calc',{a:3,b:-3}),{total:{sum:0}});
  def.steps[0].agentId=savedAgent.id;
  await publish(def,201);
  def.parameters[1].type='boolean';
  await publish(def,422);
  def.steps[0].capability.version='2.2.0';
  await publish(def,422);
});
