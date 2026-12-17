const {test} = require('node:test');
const assert = require('node:assert/strict');
const {runArticle, articleSkills} = require('../dist/apps/personal-agent/application/article.js');
const {profiles, validResult} = require('../dist/packages/shared/contracts.js');
const children = () => articleSkills.map(skill => ({skill, state:'waiting'}));

test('Çeviri tamamlanınca iki uzman aynı Türkçe çıktıyı paralel alır', async () => {
  const steps = children();
  const gate = Promise.withResolvers();
  const seen = [];
  const job = runArticle(steps, 'Hello', async (child,text) => {
    seen.push([child.skill,text]);
    if(child.skill === 'language') child.output={output:{language:'en'}};
    else if(child.skill === 'translate') {
      child.output = {profile:profiles.translate,mode:'model',output:{text:'Merhaba'}};
      assert.equal(validResult(profiles.translate,child.output),true);
    } else await gate.promise;
    child.state='completed';
  });
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(seen,[['language','Hello'],['translate','Hello'],['summary','Merhaba'],['keywords','Merhaba']]);
  gate.resolve();
  await job;
  assert.ok(steps.every(step=>step.state==='completed'));
});

test('Çeviri başarısızsa kaynak metin diğer uzmanlara gitmez', async () => {
  const steps=children();
  await runArticle(steps,'Hello',async child=>{child.state=child.skill==='language'?'completed':'failed';child.output={output:{language:'en'}}});
  assert.deepEqual(steps.map(c=>c.state),['completed','failed','skipped','skipped']);
  assert.equal(validResult(profiles.translate,{profile:profiles.translate,mode:'model',output:{text:' '}}),false);
});

for (const [first,second,expected] of [
  ['tr',null,['language','summary','keywords']],
  ['und','tr',['language','languageModel','summary','keywords']],
  ['und','en',['language','languageModel','translate','summary','keywords']],
  ['und','und',['language','languageModel']],
  [null,null,['language']],
]) {
  test(`Makale dili ${first} → ${second}`,async ()=>{
    const steps=children(), seen=[];
    await runArticle(steps,'original',async (child,text)=>{
      seen.push(child.skill);
      child.state=first?'completed':'failed';
      if (child.skill==='translate') child.output={output:{text:'translated'}};
      else if (['summary','keywords'].includes(child.skill)) child.received=text;
      else child.output={output:{language:child.skill==='language'?first:second}};
    });
    assert.deepEqual(seen,expected);
    for(const step of steps.slice(-2)) {
      if(expected.includes(step.skill)) assert.equal(step.received,second==='en'?'translated':'original');
      else assert.equal(step.error,'language_unresolved');
    }
  });
}
