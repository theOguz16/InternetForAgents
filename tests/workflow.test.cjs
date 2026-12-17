const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { parseWorkflow } = require('../dist/apps/personal-agent/application/workflow-definition.js');
const { pointerSegments } = require('../dist/apps/personal-agent/domain/workflow.js');
const { workflowSchema } = require('../dist/packages/shared/workflow-contract.js');

const root = join(__dirname, '..');
const example = JSON.parse(readFileSync(join(root, 'examples', 'workflows', 'code-review-tests.json'), 'utf8'));
const clone = () => structuredClone(example);
const codes = result => (result.ok ? [] : result.errors.map(e => e.code));
const step = (id, input, extra = {}) => ({
  id, capability: { id: 'team/x', version: '1.0.0' }, requires: { sideEffects: 'none' },
  input, outputs: ['/out'], budget: { timeoutMs: 1000, maxOutputBytes: 10 }, required: true, ...extra,
});
const wf = steps => ({ workflowVersion: 'ifa-workflow.v1', id: 'team/wf', version: '1.0.0', title: 't', steps });
const fromInput = { source: 'input', pointer: '/x' };
const fromStep = (s, pointer = '/out') => ({ source: 'step', step: s, pointer });

test('D02: örnek code workflow parse edilir; sıra bağımlılığa ve tanım sırasına uyar', () => {
  const result = parseWorkflow(example);
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.order, ['generate', 'review', 'tests']);
  // Bağımlılık tanım sırasından bağımsız: ters yazılsa da üretici önce gelir.
  const reversed = clone(); reversed.steps.reverse();
  assert.deepEqual(parseWorkflow(reversed).order, ['generate', 'tests', 'review']);
});

test('D02: döngü, kendine referans ve bilinmeyen adım reddedilir', () => {
  const cycle = parseWorkflow(wf([step('a', { x: fromStep('c') }), step('b', { x: fromStep('a') }), step('c', { x: fromStep('b') })]));
  assert.deepEqual(codes(cycle), ['cycle']);
  assert.equal(cycle.errors[0].detail, 'a -> c -> b -> a');
  assert.deepEqual(codes(parseWorkflow(wf([step('a', { x: fromStep('a') })]))), ['self_reference']);
  const unknown = parseWorkflow(wf([step('a', { x: fromStep('ghost') })]));
  assert.deepEqual(codes(unknown), ['unknown_step']);
  assert.equal(unknown.errors[0].path, '/steps/0/input/x/step');
  assert.deepEqual(codes(parseWorkflow(wf([step('a', fromInput && { x: fromInput }), step('a', { x: fromInput })]))), ['duplicate_step']);
});

test('D02: eksik kaynak alanı reddedilir; yalnız açılan çıktı ve altı okunabilir', () => {
  const missing = clone(); missing.steps[1].input.code.pointer = '/explanation';
  const result = parseWorkflow(missing);
  assert.deepEqual(codes(result), ['unknown_source_field']);
  assert.equal(result.errors[0].detail, 'generate/explanation');
  // Açılmış alanın alt alanı okunabilir; benzer önekli kardeş alan okunamaz.
  assert.equal(parseWorkflow(wf([step('a', { x: fromInput }, { outputs: ['/items'] }), step('b', { x: fromStep('a', '/items/0') })])).ok, true);
  assert.deepEqual(codes(parseWorkflow(wf([step('a', { x: fromInput }, { outputs: ['/co'] }), step('b', { x: fromStep('a', '/code') })]))), ['unknown_source_field']);
  assert.deepEqual(codes(parseWorkflow(wf([step('a', { x: { source: 'step', pointer: '/out' } })]))), ['missing_step_ref']);
  assert.deepEqual(codes(parseWorkflow(wf([step('a', { x: { source: 'input', step: 'a', pointer: '/x' } })]))), ['unexpected_step_ref']);
});

test('D02: güvensiz ifade/pointer reddedilir; yalnız RFC 6901 pointer kabul edilir', () => {
  for (const pointer of ['${input.spec}', 'spec', '/a/~2', '/a~', `/${'a/'.repeat(8)}a`, `/${'x'.repeat(300)}`]) {
    const result = parseWorkflow(wf([step('a', { x: { source: 'input', pointer } })]));
    assert.ok(codes(result).some(c => c === 'invalid_pointer' || c === 'invalid_workflow'), `${pointer} -> ${JSON.stringify(codes(result))}`);
  }
  for (const pointer of ['/__proto__/polluted', '/constructor/prototype', '/a/prototype']) {
    assert.deepEqual(codes(parseWorkflow(wf([step('a', { x: { source: 'input', pointer } })]))), ['unsafe_pointer'], pointer);
  }
  assert.deepEqual(codes(parseWorkflow(wf([step('a', { x: fromInput }, { outputs: ['/__proto__'] })]))), ['unsafe_pointer']);
  // İfade yerine nesne, fonksiyon kaynağı veya ek alan şema düzeyinde reddedilir.
  for (const mapping of [{ source: 'expr', pointer: '/x' }, { source: 'input', pointer: '/x', eval: '1+1' }, '/x', { $ref: '#/x' }]) {
    assert.deepEqual([...new Set(codes(parseWorkflow(wf([step('a', { x: mapping })]))))], ['invalid_workflow'], JSON.stringify(mapping));
  }
  assert.deepEqual(pointerSegments('/a~1b/c~0d'), ['a/b', 'c~d']);
  assert.deepEqual(pointerSegments(''), []);
  assert.equal(Object.prototype.polluted, undefined);
});

test('D02: şema sınırları, yan etki, bütçe ve zorunlu→isteğe bağlı çelişkisi', () => {
  const bad = (mutate) => { const w = clone(); mutate(w); return [...new Set(codes(parseWorkflow(w)))]; };
  assert.deepEqual(bad(w => { w.steps[0].requires.sideEffects = 'network'; }), ['invalid_workflow']);
  assert.deepEqual(bad(w => { w.steps[0].budget.timeoutMs = 60001; }), ['invalid_workflow']);
  assert.deepEqual(bad(w => { w.steps[0].budget.maxOutputBytes = 131073; }), ['invalid_workflow']);
  assert.deepEqual(bad(w => { w.steps[0].capability.version = '1.0'; }), ['invalid_workflow']);
  assert.deepEqual(bad(w => { w.steps[0].id = 'Generate'; }), ['invalid_workflow']);
  assert.deepEqual(bad(w => { w.steps[0].input = {}; }), ['invalid_workflow']);
  assert.deepEqual(bad(w => { w.extra = true; }), ['invalid_workflow']);
  assert.deepEqual(bad(w => { w.workflowVersion = 'ifa-workflow.v2'; }), ['invalid_workflow']);
  assert.deepEqual(bad(w => { w.steps = Array.from({ length: 17 }, (_, i) => step(`s${i}`, { x: fromInput })); }), ['invalid_workflow']);
  assert.deepEqual(bad(w => { w.steps[0].required = false; }), ['required_depends_on_optional'], 'tests zorunlu, generate isteğe bağlı olamaz');
  assert.deepEqual(codes(parseWorkflow({ ...wf([step('a', { x: fromInput })]), title: 'x'.repeat(70000) })), ['workflow_too_large']);
  for (const value of [null, 'workflow', [], 42]) assert.equal(parseWorkflow(value).ok, false);
});

test('D02: yayımlanan şema dosyası çalışma anı tanımıyla aynı; domain saf', () => {
  const published = JSON.parse(readFileSync(join(root, 'schemas', 'ifa-workflow.v1.schema.json'), 'utf8'));
  const { $schema, $id, ...rest } = published;
  assert.equal($schema, 'http://json-schema.org/draft-07/schema#');
  assert.deepEqual(rest, JSON.parse(JSON.stringify(workflowSchema)));
  const domain = readFileSync(join(root, 'apps', 'personal-agent', 'domain', 'workflow.ts'), 'utf8');
  assert.equal(/^\s*import\s/m.test(domain), false, 'workflow domain hiçbir şey import etmez');
});

test('Makale örneği: iki tüketici de doğrudan çeviri çıktısını okur', () => {
  const example = require('../examples/workflows/article-analysis.json');
  const result = parseWorkflow(example);
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.order, ['translate', 'summary', 'keywords']);
  for (const step of example.steps.slice(1)) {
    assert.deepEqual(step.input.text, { source: 'step', step: 'translate', pointer: '/text' });
  }
});

const { compileWorkflow } = require('../dist/apps/personal-agent/application/workflow-executor.js');
const graph = () => wf([
  step('f',{left:fromStep('d'),right:fromStep('e')}),
  step('e',{x:fromStep('c')}), step('d',{x:fromStep('b')}),
  step('b',{x:fromStep('a')}), step('c',{x:fromStep('a')}),
  step('a',{x:fromInput}),
]);

test('DAG: B beklerken E başlar, F hem D hem E sonucunu alır', async () => {
  const gate = Promise.withResolvers();
  const seen = [];
  const execution = compileWorkflow(graph())({x:0}, async ({id}, input) => {
    seen.push([id,input]);
    if (id === 'b') await gate.promise;
    return {out:id==='f'?input.left+input.right:input.x+1};
  });
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(seen.map(([id])=>id),['a','b','c','e']);
  gate.resolve();
  const result = await execution;
  assert.deepEqual(seen.slice(-2),[['d',{x:2}],['f',{left:3,right:3}]]);
  assert.deepEqual(result.get('f'),{state:'completed',output:{out:6}});
});

test('DAG: bir dalın hatası yalnız bağımlı adımları engeller', async () => {
  const result = await compileWorkflow(graph())({x:0},async ({id})=>{
    if(id==='b') throw Error('offline');
    return {out:1};
  });
  assert.equal(result.get('b').state,'failed');
  assert.equal(result.get('d').state,'skipped');
  assert.equal(result.get('e').state,'completed');
  assert.equal(result.get('f').state,'skipped');
});

test('DAG: geçersiz graf çalışmaz ve fazla büyük çıktı tüketiciye geçmez', async () => {
  assert.throws(()=>compileWorkflow(wf([step('a',{x:fromStep('a')})])),/invalid_workflow/);
  const results = await compileWorkflow(graph())({x:0},async ()=>({out:'too long'}));
  assert.equal(results.get('a').state,'failed');
  assert.equal(results.get('b').state,'skipped');
});

test('API çıktısı yalnız adımın ilan ettiği alanlardan seçilir',()=>{
  const def=wf([step('a',{x:fromInput},{exports:['/secret']})]);
  assert.ok(codes(parseWorkflow(def)).includes('unknown_source_field'));
  def.steps[0].exports=['/out'];
  assert.equal(parseWorkflow(def).ok,true);
});

test('İsteğe bağlı alt adımın hatası yalnızca kendi çıktısını kaldırır', async ()=>{
  const {preparePublished,workflowStatus}=require('../dist/apps/personal-agent/application/published.js');
  const flow=structuredClone(require('../examples/workflows/article-analysis.json'));
  const [translate,summary,keywords]=flow.steps;
  keywords.required=false;
  const wrap=(id,outputs)=>({...flow,steps:[{...translate,id,capability:{id:'workflow/'+id,version:'1.0.0'},outputs,exports:outputs}]});
  const inner=wrap('inner',['/summary','/keywords']);
  const outer=wrap('outer',['/summary','/keywords']);
  const lookup=id=>({definition_json:JSON.stringify(id==='outer'?inner:flow)});
  const run=async c=>{
    if(c.skill==='keywords'){c.state='failed';return}
    c.state='completed';
    c.output={mode:'fixture',output:{text:'test',summary:'özet'}};
  };
  const plan=preparePublished(outer,lookup);
  await plan.start('test',run);
  assert.equal(workflowStatus(plan.children),'completed');
  assert.deepEqual({...plan.children[0].output.output},{summary:'özet'});
  keywords.required=true;
  const mandatory=preparePublished(outer,lookup);
  await mandatory.start('test',run);
  assert.equal(workflowStatus(mandatory.children),'failed');
  summary.required=false;
  outer.steps.push({...summary,id:'consumer',required:true,input:{text:{source:'step',step:'outer',pointer:'/summary'}}});
  assert.equal(preparePublished(outer,lookup),undefined);
  assert.equal(workflowStatus([{required:false,state:'failed'}]),'failed');
  assert.equal(workflowStatus([{required:false,state:'failed'},{required:false,state:'completed'}]),'completed');
  assert.equal(workflowStatus([{required:true,state:'unknown'},{required:false,state:'completed'}]),'unknown');
});

test('Service parameter names, references and output aliases are validated',()=>{
  const def=structuredClone(require('../examples/workflows/wikipedia.json'));
  def.parameters=[{name:'topic',type:'string',required:true}];
  assert.equal(parseWorkflow(def).ok,false);
  def.steps[0].input={topic:{source:'input',pointer:'/topic'}};
  assert.equal(parseWorkflow(def).ok,true);
  def.steps[0].aliases={'/title':'source'};
  assert.equal(parseWorkflow(def).ok,false);
  def.steps[0].aliases={'/title':'headline'};
  assert.equal(parseWorkflow(def).ok,true);
  def.parameters.push(def.parameters[0]);
  assert.equal(parseWorkflow(def).ok,false);
});
