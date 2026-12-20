import Ajv from "ajv";
import callSchema from "../../schemas/ifa-call.v1.schema.json";
import replySchema from "../../schemas/ifa-result.v1.schema.json";
import { validateManifest, type Capability } from "../capabilities/manifest.js";
import { profiles, schemas, type Specialist, type SpecialistResult } from "./contracts.js";

const ajv = new Ajv();
const call = ajv.compile(callSchema), reply = ajv.compile(replySchema);
const examples = {
  weather:{city:"Ankara",country:"TR",source:"https://open-meteo.com/",text:"Ankara",daily:[{date:"2026-01-01",minC:0,maxC:5}]},
  wikipedia:{text:"Ankara Türkiye'nin başkentidir.",title:"Ankara",source:"https://tr.wikipedia.org/?curid=1"},
  statistics:{words:1,sentences:1,characters:6}, keywords:{keywords:["ankara"]},
  language:{language:"und"},languageModel:{language:"und",model:"local"},
  translate:{text:"Ankara"},summary:{summary:"Ankara"}
};
const weatherInput = {type:"object",additionalProperties:false,required:["city"],properties:{
  city:{type:"string",minLength:2,maxLength:100},country:{type:"string",minLength:2,maxLength:2},
  days:{type:"integer",minimum:1,maximum:7},includeWind:{type:"boolean"}
}};
export const validWeather=ajv.compile(weatherInput);
// Yerel doğrulayıcıdaki düzenli ifadeler uzak manifestlerin izinli alt kümesinde yok.
function publicSchema(schema:any):any {
  const {pattern, ...out} = schema;
  if (out.properties) out.properties = Object.fromEntries(Object.entries(out.properties).map(([k,v])=>[k,publicSchema(v)]));
  if (out.items) out.items = publicSchema(out.items);
  if (out.enum || typeof out.const==="string") out.type ??= "string";
  if (out.type==="string") out.maxLength ??= 32768;
  if (["integer","number"].includes(out.type)) out.maximum ??= Number.MAX_SAFE_INTEGER;
  return out;
}
export function builtinManifest(role:Specialist, executionMode:SpecialistResult["mode"]) {
  const id=profiles[role];
  return validateManifest({manifestVersion:"ifa-manifest.v1",capabilities:[{
    id,version:"1.0.0",skillId:id,title:role,description:role+" ("+executionMode+")",
    executionMode,sideEffects:"none",inputSchema:role==="weather"?weatherInput:publicSchema(schemas[id].input),
    outputSchema:publicSchema(schemas[id].result.properties.output),
    examples:[{input:role==="weather"?{city:"Ankara"}:{text:"Ankara"},output:examples[role]}]
  }]},[id]);
}
type Call = {llm?:{policy:"auto"|"never"|"always";grant?:string};contract:"ifa-call.v1";capability:{id:string;version:string};invocationId:string;input:Record<string,unknown>};
type Reply = Omit<SpecialistResult,"profile"> & Pick<Call,"capability"|"invocationId"> & {contract:"ifa-result.v1"};
export function binding(cap:Capability) {
  const validator=new Ajv();
  const input=validator.compile(cap.inputSchema), output=validator.compile(cap.outputSchema);
  const matches=(ref:Call["capability"])=>ref.id===cap.id && ref.version===cap.version;
  return {
    accepts(data:unknown):data is Call {
      const value=data as Call;
      return !!call(data) && matches(value.capability) && !!input(value.input);
    },
    verifies(data:unknown, invocationId:string):data is Reply {
      const value=data as Reply;
      return !!reply(data) && matches(value.capability) && value.invocationId===invocationId &&
        (cap.executionMode==="hybrid" ? ["model","deterministic"].includes(value.mode) : value.mode===cap.executionMode) && !!output(value.output);
    }
  };
}
