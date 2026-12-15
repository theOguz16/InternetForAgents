const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const { detectLanguage } = require('../dist/services/language/detect.js');
const { extractKeywords } = require('../dist/services/keywords/extract.js');
const { mountSpecialist } = require('../dist/services/shared/a2a.js');
const { registryRouter } = require('../dist/services/registry/router.js');
const { personalRouter } = require('../dist/services/personal/router.js');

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
  const { summarize } = require('../dist/services/summary/handler.js');
  assert.equal(summarize('Bugün hava güzel. Robot sensör kullanır. Sensör ölçüm yapar. Robot çalışır.'), 'Robot sensör kullanır.');
  assert.equal(summarize('🌍'.repeat(2100)), '🌍'.repeat(1999) + '…');
});

test('İstatistik: birleşik karakterler, boşluklar ve noktalama', async () => {
  const { handler } = require('../dist/services/statistics/handler.js');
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
    const { handler } = require(`../dist/services/${role}/handler.js`);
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
});

test('SQLite: Personal iş/anahtar geri yükleme ve yarım işi tekrar göndermeme', async t => {
  const { mkdtempSync, rmSync } = require('node:fs');
  const { tmpdir } = require('node:os');
  const { join } = require('node:path');
  const { createHash } = require('node:crypto');
  const { PersonalStore } = require('../dist/services/personal/store.js');
  const dir = mkdtempSync(join(tmpdir(), 'ifa-personal-'));
  const path = join(dir, 'jobs.sqlite');
  const body = { text: 'Merhaba dünya', skills: ['language'] };
  const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  let store = new PersonalStore(path);
  const completed = { id: 'done', status: 'completed', revision: 3, createdAt: new Date().toISOString(), children: [{ skill: 'language', state: 'completed', output: { profile: 'text-language.v1', mode: 'deterministic', output: { language: 'tr' } } }] };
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
  const { SqliteTaskStore } = require('../dist/services/shared/task-store.js');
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
  const { RegistryStore } = require('../dist/services/registry/store.js');
  const dir = mkdtempSync(join(tmpdir(), 'ifa-registry-'));
  const path = join(dir, 'registry.sqlite');
  let store = new RegistryStore(path);
  const agent = await serve(t, (app, base) => mountSpecialist(app, 'language', base, require('../dist/services/language/handler.js').handler));
  const allowed = new Set([agent]);
  const registry = await serve(t, app => app.use('/v1', registryRouter(allowed, store)));
  const body = { cardUrl: `${agent}/.well-known/agent-card.json` };
  const first = await post(`${registry}/v1/agents`, body);
  assert.equal(first.status, 201);
  const original = await first.json();
  store.close(); store = new RegistryStore(path);
  const restored = await serve(t, app => app.use('/v1', registryRouter(allowed, store)));
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const discovery = await (await fetch(`${restored}/v1/agents?profile=text-language.v1`)).json();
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
  const { RegistryStore } = require('../dist/services/registry/store.js');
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
  const { PersonalStore } = require('../dist/services/personal/store.js');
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
  const {handler} = require('../dist/services/summary/handler.js');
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
  const {PersonalStore}=require('../dist/services/personal/store.js');
  const {mountAuth}=require('../dist/services/personal/auth.js');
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
  const {registryHeaders,graceMs}=require('../dist/services/shared/registry-access.js');
  const {RegistryStore}=require('../dist/services/registry/store.js');
  const {runChild}=require('../dist/services/personal/orchestrator.js');
  const {handler}=require('../dist/services/keywords/handler.js');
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
  const {PersonalStore}=require('../dist/services/personal/store.js');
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
