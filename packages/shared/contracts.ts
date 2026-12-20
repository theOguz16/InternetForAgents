import Ajv from "ajv";
export const profiles = { weather:"ifa-demo/weather", wikipedia: "ifa-demo/wikipedia", languageModel: "ifa-demo/language-model", translate: "ifa-demo/translate", language: "ifa-demo/language", keywords: "ifa-demo/keywords", summary: "ifa-demo/summary", statistics: "ifa-demo/statistics" } as const;
export type Specialist = keyof typeof profiles;
export interface TextInput { text: string }
export interface SpecialistResult { profile: string; mode: "fixture" | "deterministic" | "model" | "external"; output: unknown }
export interface SpecialistHandler { readonly mode: SpecialistResult["mode"]; execute(input: TextInput, reportGateway?: (start:number) => void): Promise<SpecialistResult> }
const ajv = new Ajv({ allErrors: true });
// Aynı şemalar çalışma anında doğrulanır ve ekip için JSON olarak yayımlanır.
export const schemas = Object.fromEntries(Object.entries(profiles).map(([role, profile]) => {
  const count = { type: "integer", minimum: 0, maximum: 8000 };
  const output = role === "weather"
    ? {type:"object", additionalProperties:false, required:["city","country","text","source","daily"], properties:{
      city:{type:"string",maxLength:128},country:{type:"string",pattern:"^[A-Z]{2}$"},
      source:{const:"https://open-meteo.com/"},text:{type:"string",minLength:1,maxLength:2000},
      daily:{type:"array",minItems:1,maxItems:7,items:{type:"object",additionalProperties:false,
        required:["date","minC","maxC"],properties:{date:{type:"string",pattern:"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"},
        minC:{type:"number"},maxC:{type:"number"},windKmh:{type:"number",minimum:0}}}}
    }} : role === "wikipedia"
    ? { type:"object", additionalProperties:false, required:["text","title","source"], properties:{
        text:{type:"string",minLength:1,maxLength:3000}, title:{type:"string",minLength:1,maxLength:300},
        source:{type:"string",pattern:"^https://tr[.]wikipedia[.]org/[?]curid=[0-9]+$"}
      }}
    : role === "statistics"
    ? { type: "object", additionalProperties: false, required: ["words", "sentences", "characters"],
        properties: { words: count, sentences: count, characters: count } }
    : role === "languageModel"
    ? { type: "object", additionalProperties: false, required: ["language","model"], properties: { language: { enum: ["tr","en","und"] }, model: { type: "string", minLength: 1, maxLength: 128 } } }
    : role === "language"
    ? { type: "object", additionalProperties: false, required: ["language"], properties: { language: { enum: ["tr", "en", "und"] } } }
    : role === "keywords"
    ? { type: "object", additionalProperties: false, required: ["keywords"], properties: { keywords: { type: "array", maxItems: 10, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 128 } } } }
    : { type: "object", additionalProperties: false, required: [role === "translate" ? "text" : "summary"], properties: {
      queueMs: { type: "integer", minimum: 0 }, executionMs: { type: "integer", minimum: 0 },
      selection: { type: "object", additionalProperties: false, required: ["policy", "candidates"], properties: {
        policy: { enum: ["agent", "gateway", "fast", "balanced", "quality"] },
        candidates: { type: "array", minItems: 1, maxItems: 32, items: {
          type: "object", additionalProperties: false, required: ["model","ms","success","coverage"], properties: {
            model: { type: "string", minLength: 1, maxLength: 128 }, ms: { type: "number", minimum: 0 },
            success: { type: "number", minimum: 0, maximum: 1 }, coverage: { type: "number", minimum: 0, maximum: 1 }
          }
        }}
      }},
      model: { type: "string", minLength: 1 }, durationMs: { type: "integer", minimum: 0 }, [role === "translate" ? "text" : "summary"]: { type: "string", minLength: 1, maxLength: role === "translate" ? 8000 : 2000, pattern: "\\S" } } };
  return [profile, {
    input: { type: "object", additionalProperties: false, required: ["text"], properties: { text: { type: "string", minLength: 1, maxLength: 8000, pattern: "\\S" } } },
    result: { type: "object", additionalProperties: false, required: ["profile", "mode", "output"], properties: { profile: { const: profile }, mode: role==="weather" || role==="wikipedia" ? {const:"external"} : { enum: ["fixture", "deterministic", "model"] }, output } },
  }];
}));
const validators = Object.fromEntries(Object.entries(schemas).map(([id, schema]) => [id, { input: ajv.compile(schema.input), result: ajv.compile(schema.result) }]));
export function validInput(profile: string, value: unknown): value is TextInput { return validators[profile]?.input(value) === true; }
export function validResult(profile: string, value: unknown): value is SpecialistResult { return validators[profile]?.result(value) === true; }
