import { createAgent } from '../../packages/agent-sdk/index.js';
import { capability as addition } from '../math-agent/server.mjs';

export const capability={
  ...addition,id:'example/explain-add',skillId:'explain-add',version:'1.0.0',
  title:'Açıklamalı toplama',description:'Toplamı hesaplar. İstenirse model işlemi açıklar.',
  executionMode:'hybrid',
  inputSchema:{...addition.inputSchema,properties:{...addition.inputSchema.properties,explain:{type:'boolean'}}},
  outputSchema:{...addition.outputSchema,properties:{...addition.outputSchema.properties,explanation:{type:'string',maxLength:8000}}}
};

export function hybridApp(origin,gatewayPort){
  return createAgent({
    origin,service:'hybrid',capability,gatewayPort,
    async execute({a,b,explain}, {llm}){
      const sum=a+b;
      if(llm.policy==='always'||(explain && llm.available)){
        const text=await llm.generate({prompt:`Aşağıdaki örnekler gibi tek satırlık Türkçe bir açıklama yaz.
2 + 3 = 5
2 sayısına 3 eklediğimizde 5 elde ederiz.
4 + 2 = 6
4 sayısına 2 eklediğimizde 6 elde ederiz.
${a} + ${b} = ${sum}`});
        const explanation=text.split('\n').find(line=>
          [a,b,sum].every(n=>line.includes(String(n))) && /ekle|topla/i.test(line)
        )?.trim() ?? `${a} sayısına ${b} eklediğimizde ${sum} elde ederiz.`;
        return {sum,explanation};
      }
      return {sum};
    }
  });
}

if(import.meta.main){
  const port=Number(process.env.PORT??4111);
  hybridApp('http://127.0.0.1:'+port).listen(port,'127.0.0.1');
}
