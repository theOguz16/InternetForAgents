const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {builtinManifest,binding}=require('../dist/services/shared/invocation.js');
const {profiles}=require('../dist/services/shared/contracts.js');
const {preparePublished}=require('../dist/services/personal/application/published.js');

test('Tüm yerleşik agentlar çağrı, sürüm, mod ve yanıt kimliğini doğrular',()=>{
  for(const role of Object.keys(profiles)){
    const mode=['weather','wikipedia'].includes(role)?'external':['languageModel','translate'].includes(role)?'model':'deterministic';
    const cap=builtinManifest(role,mode).capabilities[0];
    const contract=binding(cap);
    const {id,version}=cap, invocationId=randomUUID();
    const {input,output}=cap.examples[0];
    const call={contract:'ifa-call.v1',invocationId,capability:{id,version},input};
    const reply={contract:'ifa-result.v1',invocationId,capability:{id,version},mode,output};
    assert.ok(contract.accepts(call));
    assert.ok(!contract.accepts({profile:id,text:'Ankara'}));
    assert.ok(!contract.accepts({...call,capability:{id,version:'2.0.0'}}));
    assert.ok(contract.verifies(reply,invocationId));
    for(const patch of [{invocationId:randomUUID()},{mode:'fixture'},{output:{}},{capability:{id:'other/example',version}}])
      assert.ok(!contract.verifies({...reply,...patch},invocationId));
  }
});

test('Hava durumu akışında SOAP keşfi ve A2A veri tiplerini korur',async t=>{
  const express=require('express');
  const {once}=require('node:events');
  const {weatherApp}=await import('../examples/weather-agent/server.mjs');
  const {RegistryStore}=require('../dist/services/registry/store.js');
  const {registryRouter}=require('../dist/services/registry/router.js');
  const {runChild}=require('../dist/services/personal/orchestrator.js');
  async function serve(setup){
    const app=express();
    const server=app.listen(0,'127.0.0.1');
    await once(server,'listening');
    t.after(()=>server.close());
    const origin='http://127.0.0.1:'+server.address().port;
    app.use(setup(origin));
    return origin;
  }
  let received;
  const agent=await serve(origin=>weatherApp(origin,async input=>{
    received=input;
    return builtinManifest('weather','external').capabilities[0].examples[0].output;
  }));
  const store=new RegistryStore(':memory:');
  t.after(()=>store.close());
  const allowed=new Set([agent]);
  const registry=await serve(()=>express().use(express.json()).use('/v1',registryRouter(allowed,store)));
  const registration=await fetch(registry+'/v1/agents',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({cardUrl:agent+'/.well-known/agent-card.json'})});
  assert.equal(registration.status,201);
  const plan=preparePublished(require('../examples/workflows/weather.json'));
  const args={city:'Ankara',days:2,includeWind:false};
  assert.equal(plan.validate({...args,days:8}),'invalid_step_input:weather');
  await plan.start(args,(child,input,signal)=>runChild(child,input,registry,allowed,signal,()=>{}));
  assert.deepEqual(received,args);
  assert.equal(plan.children[0].state,'completed');
});

test('Eski kayıt keşiften çıkar, yeniden kayıt aynı kimliği ve sahibi korur',t=>{
  const {RegistryStore}=require('../dist/services/registry/store.js');
  const store=new RegistryStore(':memory:');
  t.after(()=>store.close());
  const cardUrl='http://localhost:4101/.well-known/agent-card.json';
  const old={id:randomUUID(),name:'Language',cardUrl,endpoint:'http://localhost:4101/a2a',registeredAt:new Date().toISOString(),profiles:['text-language.v1']};
  store.db.prepare('INSERT INTO agents VALUES (?,?,?)').run(old.id,cardUrl,JSON.stringify(old));
  store.db.prepare('INSERT INTO agent_access VALUES (?,?,?)').run(old.id,'alice',123);
  assert.deepEqual(store.list(),[]);
  assert.equal(store.get(old.id),undefined);
  const registration={...old,kind:'manifest',manifestUrl:'http://localhost:4101/ifa/capabilities.json',manifest:builtinManifest('language','deterministic')};
  const {entry,created}=store.save(registration,'alice');
  assert.equal(created,false);
  assert.equal(entry.id,old.id);
  assert.deepEqual(store.access(old.id),{owner:'alice',private_at:123});
  assert.deepEqual(store.list()[0].profiles,['ifa-demo/language']);
});
