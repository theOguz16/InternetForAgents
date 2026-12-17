const {test}=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const express=require('express');
const {createGateway}=require('../dist/services/model/server.js');
const {modelClient,listenGateway}=require('../dist/services/model/grpc.js');
const {FixtureBackend}=require('../dist/services/model/port.js');
const {registryRouter}=require('../dist/services/registry/router.js');
const {registryCall}=require('../dist/services/shared/registry-soap.js');
const {mountSpecialist}=require('../dist/services/shared/a2a.js');

test('gRPC Generate authenticates, validates model selection and returns timings',async t=>{
  const token='t'.repeat(32);
  const gateway=createGateway(new FixtureBackend(),token,{allowed:new Set(['fixture'])});
  const {server,port}=await listenGateway(0,token,gateway.generate);
  const client=modelClient(port);
  t.after(()=>{client.close();server.forceShutdown()});
  await assert.rejects(client.generate('test','wrong'),{code:16});
  await assert.rejects(client.generate('test',token,'invalid'),{code:3});
  await assert.rejects(client.generate('',token),{code:3});
  for(const model of [undefined,'fixture']){
    const result=await client.generate('test',token,model);
    assert.equal(result.model.name,'fixture');
    assert.ok(result.timing.totalMs>=0);
  }
});

test('SOAP Registry exposes WSDL and preserves ownership, visibility and faults',async t=>{
  const prior=process.env.REGISTRY_TOKEN;
  const token=process.env.REGISTRY_TOKEN='r'.repeat(32);
  t.after(()=>{if(prior===undefined)delete process.env.REGISTRY_TOKEN;else process.env.REGISTRY_TOKEN=prior});
  const app=express();
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close()});
  const origin='http://127.0.0.1:'+server.address().port;
  app.use('/v1',registryRouter(new Set([origin])));
  mountSpecialist(app,'keywords',origin,require('../dist/services/keywords/handler.js').handler);
  const wsdl=await (await fetch(origin+'/v1/soap?wsdl')).text();
  assert.match(wsdl,/RegistryBinding/);
  const call=(action,fields,owner='alice')=>registryCall(origin,action,fields,owner?{'x-ifa-owner':owner,'x-ifa-registry':token}:{},AbortSignal.timeout(5000));
  const input={cardUrl:origin+'/.well-known/agent-card.json',visibility:'private'};
  assert.equal((await call('RegisterAgent',input,null)).status,403);
  const created=await call('RegisterAgent',input);
  assert.equal(created.status,201);
  const {id}=await created.json();
  assert.equal((await call('GetAgentDetails',{id},'bob')).status,404);
  assert.equal((await call('SetVisibility',{id,visibility:'public'},'bob')).status,404);
  assert.equal((await call('SetVisibility',{id,visibility:'public'})).status,200);
  const {agents}=await (await call('DiscoverAgents',{},'bob')).json();
  assert.equal(agents[0].mine,false);
  assert.deepEqual(agents[0].profiles,['ifa-demo/keywords']);
});

test('Registry enforces the same ownership rules without HTTP or XML',async t=>{
  const {createRegistry}=require('../dist/services/registry/application/registry.js');
  const {RegistryStore}=require('../dist/services/registry/infrastructure/store.js');
  const store=new RegistryStore(':memory:');
  t.after(()=>store.close());
  const origin='http://127.0.0.1:4103';
  const registry=createRegistry(new Set([origin]),store,true);
  const {entry}=store.save({kind:'manifest',manifestUrl:origin+'/ifa/capabilities.json',manifest:require('../dist/services/shared/invocation.js').builtinManifest('summary','deterministic'),name:'Summary',cardUrl:origin+'/.well-known/agent-card.json',
    profiles:['ifa-demo/summary'],endpoint:origin+'/a2a',registeredAt:new Date().toISOString()},'alice',Date.now());
  assert.equal(registry.details(entry.id,{owner:'bob'}).status,404);
  assert.equal(registry.setVisibility(entry.id,{visibility:'public'},{}).status,403);
  assert.equal(registry.setVisibility(entry.id,{visibility:'public'},{owner:'alice'}).status,200);
  assert.equal(registry.discover('ifa-demo/summary',{owner:'bob'}).data.agents[0].id,entry.id);
});
