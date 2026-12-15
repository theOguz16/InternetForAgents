import type { WorkflowDefinition, WorkflowStep } from '../../services/personal/domain/workflow';

export const tools = {
  translate:['Çeviri','text-translate-en-tr.v1','text','A文'],
  summary:['Özet','text-summary.v1','summary','≡'],
  keywords:['Anahtar kelimeler','text-keywords.v1','keywords','#'],
  language:['Dil tespiti','text-language.v1','language','Aa'],
  statistics:['İstatistik','text-statistics.v1','words','Σ'],
} as const;
export type Skill = keyof typeof tools;
export type Block = {id:string; skill:Skill; from:string; agentId?:string; x:number; y:number};
export const skills = Object.keys(tools) as Skill[];
export function canLink(nodes: Block[], source:string, target:string) {
  const seen = new Set([target]);
  while (source) {
    const parent=nodes.find(n=>n.id===source);
    if (!parent || !['translate','summary'].includes(parent.skill) || seen.has(source)) return false;
    seen.add(source);
    source=parent.from;
  }
  return true;
}

export function encode(nodes:Block[],title:string,version:string,id:string): WorkflowDefinition {
  if (!nodes.length || nodes.length>16 || !title.trim()) throw Error('Bir ad ve 1–16 adım gerekli.');
  const steps=nodes.map((n):WorkflowStep=>{
    if (!canLink(nodes,n.from,n.id)) throw Error('Geçersiz bağlantı veya döngü.');
    const parent=nodes.find(p=>p.id===n.from);
    return {
      id:n.id, capability:{id:'ifa-demo/'+n.skill,version:'1.0.0'},
      ...(n.agentId ? {agentId:n.agentId}:{}), requires:{sideEffects:'none'},
      input:{text:parent?{source:'step',step:parent.id,pointer:'/'+tools[parent.skill][2]}:{source:'input',pointer:'/text'}},
      outputs:n.skill==='statistics'?['/words','/sentences','/characters']:['/'+tools[n.skill][2]],
      budget:{timeoutMs:60000,maxOutputBytes:16384},required:true,
    };
  });
  return {workflowVersion:'ifa-workflow.v1',id,title:title.trim(),version,steps};
}

export function decode(def:WorkflowDefinition):Block[] {
  const nodes=def.steps.map((step,i)=>{
    const skill=skills.find(s=>step.capability.id==='ifa-demo/'+s);
    if (!skill || !step.input.text) throw Error('Bu akış metin editörüyle uyumlu değil.');
    const source=step.input.text;
    return {id:step.id,skill,from:source.source==='step'?source.step:'',agentId:step.agentId,x:180+i*220,y:156};
  });
  const normalized=encode(nodes,def.title,def.version,def.id);
  def.steps.forEach((step,i)=>{
    const mapped=normalized.steps[i];
    if (step.capability.version!=='1.0.0' || !step.required || Object.keys(step.input).length!==1 ||
        step.input.text.pointer!==mapped.input.text.pointer || step.outputs.join(',')!==mapped.outputs.join(',') ||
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
