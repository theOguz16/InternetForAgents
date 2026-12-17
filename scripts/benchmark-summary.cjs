const fs = require('node:fs');
const { OllamaBackend } = require('../dist/apps/model-gateway/ollama.js');
const cases = [
  ['Yeni kütüphane pazartesi açılacak. İlk hafta giriş ücretsiz olacak.', ['kütüphane','pazartesi','ücretsiz']],
  ['Ankara’da 24 öğrenci robot geliştirdi. Robot su tüketimini ölçüyor.', ['ankara','24','robot','su']],
  ['İzmir’de yağmur başladı. Bu nedenle piknik cumartesiye ertelendi.', ['izmir','yağmur','piknik','cumartesi']],
];
async function main() {
  const origin = 'http://127.0.0.1:11434';
  const {models} = await fetch(origin+'/api/tags').then(r => r.json());
  const rows = [];
  for (const {name:model,digest} of models) {
    if (!['qwen3-vl:4b-instruct','qwen3:4b','llama3.2:3b','qwen2.5:7b-instruct'].includes(model)) continue;
    const backend = new OllamaBackend({origin,model,digest,context:8192,maxTokens:192,seed:42});
    const times = [], coverage = [];
    for (const [text,keys] of cases) {
      const start = Date.now();
      try {
        const prompt = "Summarize the following in one concise Turkish sentence using only facts from the text. Output only the Turkish sentence.\n" + text;
        const reply = await backend.generate({prompt},AbortSignal.timeout(50000));
        if (!reply.text.trim() || reply.text.length > 2000) throw Error('invalid_summary');
        times.push(Date.now()-start);
        coverage.push(keys.filter(k=>reply.text.toLocaleLowerCase('tr').includes(k)).length/keys.length);
        console.log(model,times.at(-1),reply.text.slice(0,180));
      } catch(e) { console.log(model,e.message); }
    }
    if (times.length) rows.push({model,digest,ms:Math.round(times.reduce((a,b)=>a+b)/times.length),
      success:times.length/cases.length,coverage:coverage.reduce((a,b)=>a+b)/times.length});
  }
  if (!rows.length) throw Error('No usable model');
  fs.mkdirSync('.data',{recursive:true});
  fs.writeFileSync('.data/summary-models.json',JSON.stringify(rows,null,2));
  console.table(rows.map(({digest,...row})=>row));
}
main().catch(e=>{console.error(e);process.exitCode=1});
