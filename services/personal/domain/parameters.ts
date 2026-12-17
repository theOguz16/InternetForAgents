import type { Parameter } from "./workflow.js";
export type Value = string | number | boolean;
export type Payload = Record<string,Value>;
export function checkPayload(parameters:Parameter[], input:unknown) {
  if(!input || typeof input!=="object" || Array.isArray(input)) return "invalid_input";
  const body=input as Payload;
  const extra=Object.keys(body).find(key=>!parameters.some(p=>p.name===key));
  if(extra!==undefined) return "unexpected_field:"+extra;
  for(const {name,type,required} of parameters){
    if(!Object.hasOwn(body,name)){
      if(required) return "missing_field:"+name;
      continue;
    }
    const value=body[name];
    if(typeof value!==type || (typeof value==="string" && (!value.trim() || [...value].length>8000))
        || (type==="number" && !Number.isFinite(value))) return "invalid_field:"+name;
  }
}

export function agentText(input:Payload,names:string[]){
  const entries=names.filter(n=>Object.hasOwn(input,n)).map(n=>[n,input[n]]);
  if(!entries.length) return "";
  return names.length===1 ? String(entries[0][1]) : JSON.stringify(Object.fromEntries(entries));
}
