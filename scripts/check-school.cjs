// Çalışan yerel Registry ve agentları kullanır. Sunum hesabına veri yazmaz.
const express = require('express');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const { PersonalStore } = require('../dist/apps/personal-agent/store.js');
const { mountAuth } = require('../dist/apps/personal-agent/auth.js');
const { personalRouter } = require('../dist/apps/personal-agent/router.js');
const workflow = structuredClone(require('../examples/workflows/wikipedia.json'));
// Extend only the temporary rehearsal. Existing published workflows stay unchanged.
const fields = ['/wordCount','/sentenceCount','/avgWordsPerSentence','/readingTimeSeconds','/level'];
workflow.steps.push({
  id:'readability', capability:{id:'text/readability',version:'1.0.0'},
  requires:{sideEffects:'none'}, required:true,
  input:{text:{source:'step',step:'wikipedia',pointer:'/text'}},
  outputs:fields, exports:fields, budget:{timeoutMs:10000,maxOutputBytes:16384}
});

async function main() {
  const { IfaClient } = await import('../packages/sdk/index.js');
  const registry = 'http://127.0.0.1:4001';
  const allowed = new Set([4108,4103,4102,4113].map(port=>'http://127.0.0.1:'+port));
  const health = await fetch('http://127.0.0.1:4002/health');
  assert.equal((await health.json()).service,'personal');
  const wsdl = await fetch(registry+'/v1/soap?wsdl');
  assert.match(await wsdl.text(),/DiscoverAgents/);
  console.log('✓ Personal ve Registry WSDL erişilebilir');

  const store = new PersonalStore(':memory:');
  const app = express();
  app.use(express.json());
  mountAuth(app,store.auth);
  app.use('/v1',personalRouter(registry,allowed,store));
  const server = app.listen(0,'127.0.0.1');
  try {
    await once(server,'listening');
    const baseUrl = 'http://127.0.0.1:'+server.address().port;
    const headers = {'Content-Type':'application/json','X-IFA-Client':'web'};
    async function post(path,body) {
      const response = await fetch(baseUrl+'/v1/'+path,{method:'POST',headers,body:JSON.stringify(body)});
      if (!response.ok) throw Error(path+' HTTP '+response.status);
      if (response.headers.has('set-cookie')) headers.cookie=response.headers.get('set-cookie').split(';')[0];
      return response.json();
    }
    await post('auth/register',{name:'school_demo',password:crypto.randomUUID()});
    const {token}=await post('auth/keys',{});
    const {id}=await post('workflows',workflow);
    await post('workflows/'+id+'/versions',{revision:1});
    await post('workflows/'+id+'/versions/'+workflow.version+'/services',{slug:'research'});
    console.log('✓ Geçici Node.js API üzerinde araştırma akışı yayımlandı');
    const client = new IfaClient({apiKey:token,baseUrl});
    const result = await client.run('research','Nikola Tesla');
    const [[,job]]=store.load().jobs;
    for (const child of job.children) {
      assert.equal(child.trace?.soap.status, 'completed', child.stepId);
      assert.equal(child.trace.attempts.at(-1)?.status, 'completed', child.stepId);
      assert.equal(Boolean(child.trace.grpcReported), child.stepId === 'summary', child.stepId);
      if (child.stepId === 'summary') {
        const {grpc,attempts}=child.trace;
        assert.ok(grpc && grpc.startedAt >= attempts.at(-1).startedAt && grpc.endedAt <= attempts.at(-1).endedAt);
      }
      if (child.stepId !== 'wikipedia') assert.deepEqual(child.dependsOn, ['wikipedia']);
    }
    const steps=job.children.map(child=>({
      protokol:child.trace.grpcReported ? "SOAP → A2A → gRPC" : "SOAP → A2A",
      adim:child.stepId, durum:child.state, mod:child.output?.mode,
      model:child.output?.output?.model??'-'
    }));
    console.table(steps);
    for(const [id,mode] of Object.entries({wikipedia:'external',summary:'model',keywords:'deterministic',readability:'deterministic'})){
      const step=steps.find(row=>row.adim===id);
      assert.equal(step?.durum,'completed',id);
      assert.equal(step.mod,mode,id);
      if(mode==='model') assert.ok(step.model && step.model!=='-');
    }
    assert.equal(result.wikipedia?.title,'Nikola Tesla');
    assert.match(result.wikipedia.source,/^https:\/\/tr\.wikipedia\.org\//);
    assert.ok(result.summary?.summary?.trim());
    assert.ok(Array.isArray(result.keywords?.keywords) && result.keywords.keywords.length);
    const article = job.children.find(c=>c.stepId==='wikipedia').output.output.text;
    const words = article.match(/[\p{L}\p{N}]+/gu).length;
    assert.equal(result.readability.wordCount,words);
    assert.equal(result.readability.readingTimeSeconds,Math.ceil(words*60/200));
    assert.ok(result.readability.sentenceCount>0);
    console.log('✓ Wikipedia, özet, anahtar kelimeler ve okuma süresi doğrulandı');
    console.log(result);
  } finally {
    server.close();
    store.close();
  }
}
main().catch(error=>{
  console.error('Prova tamamlanamadı.',error.message);
  process.exitCode=1;
});
