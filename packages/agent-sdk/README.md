# @ifa/agent-sdk

Node.js 24 ve ESM ile tek yetenekli bir A2A agentı oluşturur. Depo kökünde `npm pack ./packages/agent-sdk` çalıştır. Tüketici projesinde üretilen arşivi `npm install /path/to/ifa-agent-sdk-0.1.0.tgz` ile kur.

```js
import {createAgent} from '@ifa/agent-sdk';

const number={type:'number',minimum:-100,maximum:100};
const capability={
  id:'demo/double',version:'1.0.0',skillId:'double',title:'İki katı',
  description:'Bir sayının iki katını hesaplar.',executionMode:'deterministic',sideEffects:'none',
  inputSchema:{type:'object',additionalProperties:false,required:['n'],properties:{n:number}},
  outputSchema:{type:'object',additionalProperties:false,required:['result'],
    properties:{result:{type:'number',minimum:-200,maximum:200}}},
  examples:[{input:{n:4},output:{result:8}}]
};
createAgent({
  origin:'http://127.0.0.1:4112',service:'double',capability,
  execute:({n})=>({result:2*n})
}).listen(4112,'127.0.0.1');
```

Origin adresini Registry ve Personal izin listesine ekle. Kartı `http://127.0.0.1:4112/.well-known/agent-card.json` üzerinden kaydet. SDK manifesti ve A2A endpoint'ini otomatik sunar.

## Hibrit çalışma

`executionMode: 'hybrid'` için ikinci argüman `{invocationId,llm}` içerir.
`llm.policy` değeri auto, never veya always olur. `llm.available` true ise
`await llm.generate({prompt})` bir metin döndürür. Always modunda başarılı model yanıtı zorunludur.
Auto modunda izin yoksa algoritmayla devam edebilirsin. Model kullanıldıysa yanıt modu model, kullanılmadıysa deterministic olur.

Yerel demo Personal ve Gateway arasında geçici IFA_GRANT_KEY oluşturur. Ayrı çalıştırırken yalnız bu iki servise aynı rastgele anahtarı ver. Agent varsayılan olarak 127.0.0.1:4301 üzerinden gRPC kullanır. Bir izin 60 saniye geçerli ve tek kullanımlıktır. Tüketim kaydı tek Gateway sürecinin belleğindedir. Bu limit ücret veya token bütçesi sağlamaz ve agentın kendi dış servislerini kapsamaz.
