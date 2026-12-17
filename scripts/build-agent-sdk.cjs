const {mkdirSync,copyFileSync,existsSync}=require('node:fs');
const {dirname}=require('node:path');
const dir='packages/agent-sdk/runtime';
if(existsSync('packages/agent-sdk/index.js')){
  for(const path of ['packages/shared/contracts.js','packages/shared/invocation.js','packages/capabilities/manifest.js',
    'schemas/ifa-call.v1.schema.json','schemas/ifa-result.v1.schema.json','apps/model-gateway/gateway.proto']){
    mkdirSync(dirname(dir+'/'+path),{recursive:true});
    copyFileSync(path.endsWith('.proto')?path:'dist/'+path,dir+'/'+path);
  }
  require('node:fs').writeFileSync(dir+'/package.json','{"type":"commonjs"}\n');
}
