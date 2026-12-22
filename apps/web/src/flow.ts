import { validName, type Parameter } from '../../personal-agent/domain/workflow';
import type { WorkflowDefinition, WorkflowStep } from '../../personal-agent/domain/workflow';

export type Composite={id:string;version:string;title:string;outputs:string[];optionalOutputs?:string[]};
export type Field={type:string;minimum?:number;maximum?:number;enum?:unknown[]};
export type Capability={executionMode:string;id:string;version:string;title:string;description:string;
  inputSchema:{properties:Record<string,Field>;required?:string[]};
  outputSchema:{properties:Record<string,Field>}};
export function parametersFor(cap:Capability):Parameter[]{
  const fields=Object.entries(cap.inputSchema.properties);
  const outputs=Object.keys(cap.outputSchema.properties);
  if(!fields.length||fields.length>16||!outputs.length||outputs.length>16||outputs.some(k=>!validName(k)))
    throw Error('Bu yeteneğin alanları editör sınırlarını aşıyor.');
  return fields.map(([name,field])=>{
    const type=field.type==='integer'?'number':field.type;
    if(!validName(name)||(type!=='string'&&type!=='boolean'&&type!=='number'))
      throw Error('Editör metin, sayı ve evet/hayır girdilerini destekliyor.');
    return {name,type,required:cap.inputSchema.required?.includes(name)??false};
  });
}
export const tools = {
  dynamic:['Agent','','',''],
  composite:['Akış','','',''],
  translate:['Çeviri','ifa-demo/translate','text','A文'],
  summary:['Özet','ifa-demo/summary','summary','≡'],
  keywords:['Anahtar kelimeler','ifa-demo/keywords','keywords','#'],
  language:['Dil tespiti','ifa-demo/language','language','Aa'],
  weather:['Hava durumu','ifa-demo/weather','text','°'],
  wikipedia:['Wikipedia','ifa-demo/wikipedia','text','W'],
  statistics:['İstatistik','ifa-demo/statistics','words','Σ'],
} as const;
export type Skill = keyof typeof tools;
export type Block = {id:string; skill:Skill; llmPolicy?:'auto'|'never'|'always'; capability?:Capability; bindings?:number[]; aliases?:Record<string,string>; required?:boolean; composite?:Composite; from:string; agentId?:string; exports?:string[]; x:number; y:number};
export const skills = Object.keys(tools).filter(s=>s!=='composite'&&s!=='dynamic') as Skill[];
export function textPort(node:Block){
  if(node.capability){
    const fields=node.capability.outputSchema.properties;
    if(node.capability.id==='text/privacy-mask' && fields.maskedText?.type==='string') return '/maskedText';
    return fields.text?.type==='string'?'/text':undefined;
  }
  if(node.composite) return node.composite.outputs.find(p=>p==='/summary'||p==='/text');
  return ['translate','summary','wikipedia','weather'].includes(node.skill)?'/'+tools[node.skill][2]:undefined;
}
export function optionalSource(node:Block){
  return node.required===false || !!node.composite?.optionalOutputs?.includes(textPort(node)??'');
}
export function canLink(nodes: Block[], source:string, target:string) {
  const cap=nodes.find(n=>n.id===target)?.capability;
  if(source && cap && (cap.inputSchema.properties.text?.type!=='string'||cap.inputSchema.required?.some(k=>k!=='text'))) return false;
  const seen = new Set([target]);
  while (source) {
    const parent=nodes.find(n=>n.id===source);
    if (!parent || !textPort(parent) || seen.has(source)) return false;
    seen.add(source);
    source=parent.from;
  }
  return true;
}

export function encode(nodes:Block[],title:string,version:string,id:string,parameters:Parameter[]=[]): WorkflowDefinition {
  if (!nodes.length || nodes.length>16 || !title.trim()) throw Error('Bir ad ve 1–16 adım gerekli.');
  if(parameters.some(p=>!validName(p.name)) || new Set(parameters.map(p=>p.name)).size!==parameters.length)
    throw Error('Her alan için harfle başlayan benzersiz bir ad gir.');
  if(parameters.some((_,i)=>!nodes.some(n=>!n.from&&n.bindings?.includes(i))))
    throw Error('Her alanı en az bir giriş adımına bağla.');
  const steps=nodes.map((n):WorkflowStep=>{
    if (!canLink(nodes,n.from,n.id)) throw Error('Geçersiz bağlantı veya döngü.');
    const parent=nodes.find(p=>p.id===n.from);
    if(parent && optionalSource(parent) && n.required!==false)
      throw Error('İsteğe bağlı bir kaynağı kullanan adım da isteğe bağlı olmalı.');
    const fields=(n.bindings??[]).map(i=>parameters[i]).filter(Boolean);
    if(!parent && parameters.length && !fields.length) throw Error('Her giriş adımına alan seç.');
    if(n.capability && !parent){
      const expected=parametersFor(n.capability);
      const bound=parameters.length?fields:[{name:'text',type:'string',required:true}];
      if(expected.some(p=>p.required&&!bound.some(f=>f.name===p.name&&(f.required||n.required===false))) ||
        bound.some(f=>!expected.some(p=>p.name===f.name&&p.type===f.type))) throw Error(n.capability.title+' için girdi alanlarını kontrol et.');
    }
    const aliases=Object.fromEntries(Object.entries(n.aliases??{}).filter(([p,k])=>k&&n.exports?.includes(p)));
    const keys=(n.exports??[]).map(p=>aliases[p]??p.slice(1));
    if(keys.some(k=>!validName(k))||new Set(keys).size!==keys.length)throw Error('Çıktı adları adım içinde benzersiz ve geçerli olmalı.');
    return {
      ...(Object.keys(aliases).length?{aliases}:{}),
      id:n.id, capability:n.capability?{id:n.capability.id,version:n.capability.version}:n.composite?{id:'workflow/'+n.composite.id,version:n.composite.version}:{id:'ifa-demo/'+n.skill,version:'1.0.0'},
      ...(n.llmPolicy?{llmPolicy:n.llmPolicy}:{}),
      ...(n.agentId ? {agentId:n.agentId}:{}), requires:{sideEffects:'none'},
      input:!parent&&parameters.length?Object.fromEntries(fields.map(f=>[f.name,{source:'input',pointer:'/'+f.name}])):{text:parent?{source:'step',step:parent.id,pointer:textPort(parent)!}:{source:'input',pointer:'/text'}},
      exports:n.exports??[],
      outputs:n.capability?Object.keys(n.capability.outputSchema.properties).map(k=>"/"+k):n.composite?.outputs??(n.skill==='weather'?['/text','/city','/country','/daily','/source']:n.skill==='wikipedia'?['/text','/title','/source']:n.skill==='statistics'?['/words','/sentences','/characters']:['/'+tools[n.skill][2]]),
      budget:{timeoutMs:60000,maxOutputBytes:16384},required:n.required??true,
    };
  });
  return {workflowVersion:'ifa-workflow.v1',id,title:title.trim(),version,steps,...(parameters.length?{parameters}:{})};
}

export function decode(def:WorkflowDefinition,catalog:Composite[]=[],available:Capability[]=[]):Block[] {
  const nodes=def.steps.map((step,i)=>{
    const composite=catalog.find(a=>'workflow/'+a.id===step.capability.id&&a.version===step.capability.version);
    const capability=available.find(c=>c.id===step.capability.id&&c.version===step.capability.version);
    const skill:Skill|undefined=composite?'composite':capability?'dynamic':skills.find(s=>step.capability.id===tools[s][1]);
    const source=Object.values(step.input)[0];
    const bindings=def.parameters&&source.source==='input'?Object.keys(step.input).map(key=>def.parameters!.findIndex(f=>f.name===key)):undefined;
    if (!skill || !source) throw Error('Bu akışın gerektirdiği yetenek veya sürüm bulunamadı.');

    const exports = step.exports ?? (def.steps.some(s=>s.exports!==undefined) ? [] :
      def.steps.some(s=>s.input.text?.source==='step' && s.input.text.step===step.id) ? [] : step.outputs);
    return {id:step.id,llmPolicy:step.llmPolicy,bindings,aliases:step.aliases,required:step.required,skill,capability,composite,exports,from:source.source==='step'?source.step:'',agentId:step.agentId,x:180+i*220,y:156};
  });
  const normalized=encode(nodes,def.title,def.version,def.id,def.parameters);
  def.steps.forEach((step,i)=>{
    const mapped=normalized.steps[i];
    if (step.capability.version!==mapped.capability.version || Object.keys(step.input).length!==Object.keys(mapped.input).length ||
        Object.entries(step.input).some(([k,v])=>v.pointer!==mapped.input[k]?.pointer || v.source!==mapped.input[k]?.source) || step.outputs.join(',')!==mapped.outputs.join(',') ||
        step.budget.timeoutMs!==60000 || step.budget.maxOutputBytes!==16384)
      throw Error('Özel şemalı akışları bu editör değiştiremez.');
  });
  return arrange(nodes);
}

export function arrange(nodes:Block[]) {
  const depth=(node:Block):number=>node.from?1+depth(nodes.find(n=>n.id===node.from)!):0;
  return nodes.map(node=>{
    const d=depth(node), column=nodes.filter(n=>depth(n)===d);
    return {...node,x:180+d*222,y:column.length===1?156:64+column.indexOf(node)*150};
  });
}
