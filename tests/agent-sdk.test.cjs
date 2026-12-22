const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {once}=require('node:events');
const express=require('express');
const {listenGateway,modelClient}=require('../dist/apps/model-gateway/grpc.js');
const {issueGrant}=require('../dist/apps/model-gateway/grant.js');
const {registryRouter}=require('../dist/apps/registry/router.js');
const {runChild}=require('../dist/apps/personal-agent/orchestrator.js');
const {preparePublished}=require('../dist/apps/personal-agent/application/published.js');

test('SDK hibrit adım politikası, A2A, gRPC ve tek kullanımlık izin',async t=>{
  const key=randomUUID(),token=randomUUID();
  const previous=process.env.IFA_GRANT_KEY;
  process.env.IFA_GRANT_KEY=key;
  t.after(()=>{if(previous===undefined)delete process.env.IFA_GRANT_KEY;else process.env.IFA_GRANT_KEY=previous});
  let calls=0;
  const {server,port}=await listenGateway(0,token,async()=>{
    calls++;
    return {mode:'model',text:'5 ile 7 toplamı 12 eder.'};
  },key);
  const client=modelClient(port);
  t.after(()=>{client.close();server.forceShutdown()});
  const grant=issueGrant(key,randomUUID());
  await client.generate('test',grant);
  await assert.rejects(client.generate('test',grant),{code:16});
  await assert.rejects(client.generate('test',issueGrant(key,randomUUID(),Date.now()-61000)),{code:16});
  await assert.rejects(client.generate('test',issueGrant(randomUUID(),randomUUID())),{code:16});
  assert.equal(calls,1);
  const {hybridApp,capability}=await import('../agents/hybrid/server.mjs');
  async function serve(setup){
    const app=express();
    const srv=app.listen(0,'127.0.0.1');
    await once(srv,'listening');
    t.after(()=>srv.close());
    const origin='http://127.0.0.1:'+srv.address().port;
    app.use(setup(origin));
    return origin;
  }
  const agent=await serve(url=>hybridApp(url,port));
  const allowed=new Set([agent]);
  const registry=await serve(()=>express().use(express.json()).use('/v1',registryRouter(allowed)));
  const res=await fetch(registry+'/v1/agents',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({cardUrl:agent+'/.well-known/agent-card.json'})});
  assert.equal(res.status,201);
  const {encode,decode,parametersFor}=require('tsx/cjs/api').require('../apps/web/src/flow.ts',__filename);
  for(const [llmPolicy,explain,use] of [['never',true,false],['auto',false,false],['auto',true,true],['always',false,true]]){
    const def=encode([{id:'calc',skill:'dynamic',capability,llmPolicy,bindings:[0,1,2],from:'',exports:['/sum','/explanation']}],
      'Test','1.0.0','demo/hybrid',parametersFor(capability));
    assert.equal(decode(def,[],[capability])[0].llmPolicy,llmPolicy);
    const plan=preparePublished(def);
    const before=calls;
    await plan.start({a:5,b:7,explain},(child,input,signal)=>runChild(child,input,registry,allowed,signal,()=>{}));
    assert.equal(plan.children[0].state,'completed',JSON.stringify(plan.children));
    assert.deepEqual(plan.children[0].output.output,use?{sum:12,explanation:'5 ile 7 toplamı 12 eder.'}:{sum:12});
    assert.equal(plan.children[0].output.mode,use?'model':'deterministic');
    assert.equal(calls-before,Number(use));
  }
});

test('Editör maskeleme adımını kaydedip açınca /maskedText bağlantısını korur',async()=>{
  const {encode,decode}=require('tsx/cjs/api').require('../apps/web/src/flow.ts',__filename);
  const {capability:mask}=await import('../agents/privacy/server.mjs');
  const {capability:measure}=await import('../agents/readability/server.mjs');
  const nodes=[
    {id:'mask',skill:'dynamic',capability:mask,from:'',exports:[]},
    {id:'measure',skill:'dynamic',capability:measure,from:'mask',exports:['/wordCount']}
  ];
  const save=blocks=>encode(blocks,'Maskele ve ölç','1.0.0','demo/privacy');
  const restored=decode(save(nodes),[],[mask,measure]);
  assert.deepEqual(save(restored).steps[1].input.text,{source:'step',step:'mask',pointer:'/maskedText'});
});
