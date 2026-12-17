import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser';

import { ns, operations, type Operation } from '../../apps/registry/contracts/wsdl.js';
const soap = 'http://schemas.xmlsoap.org/soap/envelope/';
const builder = new XMLBuilder({});
const parser = new XMLParser({removeNSPrefix:true,parseTagValue:false,trimValues:false,
  isArray:name=>name==='agent'||name==='profiles'});
export function envelope(action:string, fields:object) {
  return `<s:Envelope xmlns:s="${soap}"><s:Body><${action} xmlns="${ns}">${builder.build(fields)}</${action}></s:Body></s:Envelope>`;
}
export function readEnvelope(xml:string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || !xml.includes(soap) || XMLValidator.validate(xml)!==true)
    throw Error('invalid_soap');
  const body = parser.parse(xml).Envelope?.Body;
  if (!body || Object.keys(body).length!==1) throw Error('invalid_soap');
  return body;
}
export function soapReply(action:Operation,status:number,data:any) {
  if(status>=400) return `<s:Envelope xmlns:s="${soap}"><s:Body><s:Fault><faultcode>s:${status>=500?'Server':'Client'}</faultcode><faultstring>Registry error</faultstring><detail>${builder.build({status,error:data?.error??'registry_rejected',path:data?.path})}</detail></s:Fault></s:Body></s:Envelope>`;
  const entries = action==='DiscoverAgents'?data.agents:[data];
  const agent = entries.map((e:any)=>({
    id:e.id,cardUrl:e.cardUrl,name:e.name,endpoint:e.endpoint,registeredAt:e.registeredAt,
    profiles:e.profiles,manifestUrl:e.manifestUrl,visibility:e.visibility,mine:e.mine,
    privateAt:e.privateAt??undefined,manifestJson:e.manifest?JSON.stringify(e.manifest):undefined
  }));
  return envelope(action+'Response',{status,storage:data.storage,agent});
}

export async function registryCall(origin:string,action:Operation,fields:Record<string,string>,
    headers:Record<string,string>,signal:AbortSignal) {
  const allowed:readonly string[]=operations[action];
  if(Object.entries(fields).some(([k,v])=>!allowed.includes(k)||typeof v!=='string'))
    return Response.json({error:'invalid_request'},{status:400});
  const response=await fetch(new URL('/v1/soap',origin),{
    method:'POST',headers:{...headers,'Content-Type':'text/xml; charset=utf-8',SOAPAction:'"'+ns+'/'+action+'"'},
    body:envelope(action,Object.fromEntries(allowed.map(k=>[k,fields[k]]))),signal,redirect:'error'
  });
  if(!response.headers.get('content-type')?.includes('text/xml')) throw Error('registry_unavailable');
  const body=readEnvelope(await response.text());
  if(body.Fault){
    const {status,...error}=body.Fault.detail;
    return Response.json(error,{status:Number(status)});
  }
  const result=body[action+'Response'];
  if(!response.ok || !result) throw Error('invalid_registry_reply');
  const agents=(result.agent??[]).map(({mine,privateAt,manifestJson,...entry}:any)=>({
    ...entry,profiles:entry.profiles??[],...(mine!==undefined && {mine:mine==='true',privateAt:privateAt?Number(privateAt):null}),
    ...(manifestJson && {manifest:JSON.parse(manifestJson)})
  }));
  return Response.json(action==='DiscoverAgents'?{agents,storage:result.storage}:agents[0],{status:Number(result.status)});
}
