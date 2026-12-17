import { createAgent } from '../../packages/agent-sdk/index.js';

const number={type:'number',minimum:-1000000,maximum:1000000};
export const capability={
  id:'example/add',version:'2.1.0',skillId:'add',title:'Toplama',
  description:'İki sayının toplamını hesaplar.',executionMode:'deterministic',sideEffects:'none',
  inputSchema:{type:'object',additionalProperties:false,required:['a','b'],properties:{a:number,b:number}},
  outputSchema:{type:'object',additionalProperties:false,required:['sum'],properties:{
    sum:{type:'number',minimum:-2000000,maximum:2000000}
  }},
  examples:[{input:{a:7,b:5},output:{sum:12}}]
};
export function mathApp(origin){
  return createAgent({origin,service:'math',capability,execute:({a,b})=>({sum:a+b})});
}
if(import.meta.main){
  const port=Number(process.env.PORT??4110);
  mathApp('http://127.0.0.1:'+port).listen(port,'127.0.0.1');
}
