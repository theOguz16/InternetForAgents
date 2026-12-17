const {test}=require('node:test');
const assert=require('node:assert/strict');
const {wikipedia}=require('../dist/services/wikipedia/handler.js');
const {profiles,validResult}=require('../dist/services/shared/contracts.js');
const {preparePublished}=require('../dist/services/personal/application/published.js');
const page={title:'Nikola Tesla',ns:0,pageid:13283,extract:'Elektrik mühendisi ve mucit.'};
const response=p=>Response.json({query:{pages:[p]}});

test('Wikipedia template passes the introduction to both specialists and exports the source',async()=>{
  const agent=wikipedia(async url=>{
    assert.equal(url.origin,'https://tr.wikipedia.org');
    assert.equal(url.searchParams.get('titles'),'Nikola Tesla');
    return response(page);
  });
  const plan=preparePublished(require('../examples/workflows/wikipedia.json'));
  await plan.start(page.title,async(child,text)=>{
    if(child.skill!=='wikipedia') assert.equal(text,page.extract);
    const handler=child.skill==='wikipedia'?agent:require('../dist/services/'+child.skill+'/handler.js').handler;
    child.output=await handler.execute({text,profile:profiles[child.skill]});
    assert.ok(validResult(profiles[child.skill],child.output));
    child.state='completed';
  });
  assert.deepEqual(plan.children.map(c=>c.state),['completed','completed','completed']);
  assert.deepEqual(plan.fields.wikipedia,['/title','/source']);
  assert.equal(plan.children[0].output.output.source,'https://tr.wikipedia.org/?curid=13283');
});
test('Missing and ambiguous articles and HTTP failures return no fabricated result',async()=>{
  for(const reply of [response({missing:true}),response({...page,pageprops:{disambiguation:''}}),new Response(null,{status:429})]){
    await assert.rejects(wikipedia(async()=>reply).execute({text:'Örnek'}));
  }
  let calls=0;
  const handler=wikipedia(async()=>{calls++;return response(page)});
  for(const text of ['A|B','  ','a'.repeat(201)])await assert.rejects(handler.execute({text}));
  assert.equal(calls,0);
});
